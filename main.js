import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HandLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';

// --- Configuration ---
let scene, camera, renderer, mixer, clock, model, screen;
let handLandmarker;
let audioListener, backgroundMusic; 
let isMusicPlaying = false;

const video = document.getElementById('webcam-video');
let currentActionName = "";
let activeAction;
const actions = {};
let lastGesture = "";
let gestureCount = 0;
const SMOOTH_THRESHOLD = 3;
let handDetectedTime = 0;
const HAND_DETECTION_DELAY = 1000;
let gestureChangeTime = 0;
const GESTURE_CHANGE_DELAY = 500;
let hasDetectedGesture = false;

// Boundary settings
const BOUNDARY_X = 5.0; 

// --- 1. Gesture to Action Mapping ---
const GESTURE_TO_ACTION = {
    "横一": "slide",      
    "竖一": "fly",   
    "拳头": "fight",     
    "五指": "turn_back",     
    "倒二": "ride"   
};

const ACTION_DISPLAY_NAMES = {
    "initial": "待机",
    "slide": "滑行",
    "fly": "飞行",
    "fight": "战斗",
    "turn_back": "转身",
    "ride": "骑乘"
};

const GESTURE_DISPLAY_NAMES = {
    "横一": "横一",
    "竖一": "竖一",
    "拳头": "拳头",
    "五指": "五指",
    "倒二": "倒二"
};

// --- 2. Initialization & Error Handling ---
document.getElementById('start-btn').addEventListener('click', async () => {
    try {
        // Reset variables
        hasDetectedGesture = false;
        
        // UI Transition
        const overlay = document.getElementById('overlay');
        overlay.style.opacity = '0';
        setTimeout(() => overlay.remove(), 500);
        
        // Initialize Audio Listener
        audioListener = new THREE.AudioListener();
        
        // Update Panel Status
        document.getElementById('current-gesture').innerText = "初始化AI中...";
        
        // Initialize MediaPipe
        await initMediaPipe();
        
        // Initialize Three.js with RectAreaLight
        RectAreaLightUniformsLib.init(); 
        initThreeJS();
        
        // Load Models
        await loadAllModels(); 
        
        // Start Loop
        animate();
        
        console.log("Theater started successfully!");
    } catch (err) {
        console.error("Initialization failed:", err);
        alert("Error starting theater: " + err.message);
    }
});

// --- 3. Music Control Logic (English UI) ---
document.getElementById('music-btn').addEventListener('click', () => {
    const btn = document.getElementById('music-btn');
    
    if (!backgroundMusic) {
        if (!audioListener) {
            audioListener = new THREE.AudioListener();
            if (camera) camera.add(audioListener);
        }

        backgroundMusic = new THREE.Audio(audioListener);
        const audioLoader = new THREE.AudioLoader();
        
        audioLoader.load('./music.mp3', (buffer) => {
            backgroundMusic.setBuffer(buffer);
            backgroundMusic.setLoop(true);
            backgroundMusic.setVolume(0.5);
            backgroundMusic.play();
            isMusicPlaying = true;
            btn.innerText = "Pause Music";
            btn.style.background = "rgba(139, 0, 0, 0.9)"; 
        }, 
        undefined, 
        (err) => {
            console.error("Audio failed to load:", err);
            alert("Music file 'music.mp3' not found.");
        });
    } else {
        if (isMusicPlaying) {
            backgroundMusic.pause();
            btn.innerText = "Play Music";
            btn.style.background = "rgba(40, 40, 40, 0.7)"; 
        } else {
            backgroundMusic.play();
            btn.innerText = "Pause Music";
            btn.style.background = "rgba(139, 0, 0, 0.9)";
        }
        isMusicPlaying = !isMusicPlaying;
    }
});

// --- 4. Load Models ---
async function loadAllModels() {
    const loader = new GLTFLoader();
    
    const mainGltf = await loader.loadAsync('./actions_glb/slide.glb').catch(() => {
        throw new Error("Failed to load base model './actions_glb/slide.glb'.");
    });
    
    model = mainGltf.scene;
    model.rotation.y = Math.PI / 2; 
    model.scale.set(0.35, 0.35, 0.35); 
    model.position.set(0.5, 0, 0);
    scene.add(model);

    mixer = new THREE.AnimationMixer(model);
    const actionFiles = [
        { name: 'initial', path: './actions_glb/initial.glb' },
        { name: 'slide', path: './actions_glb/slide.glb' },
        { name: 'fly', path: './actions_glb/fly.glb' },
        { name: 'fight', path: './actions_glb/fight.glb' },
        { name: 'turn_back', path: './actions_glb/turn_back.glb' },
        { name: 'ride', path: './actions_glb/ride.glb' }
    ];

    for (const item of actionFiles) {
        try {
            const res = await loader.loadAsync(item.path);
            if (res.animations.length > 0) {
                actions[item.name] = mixer.clipAction(res.animations[0]);
            }
        } catch (e) {
            console.warn(`Skipped action: ${item.name}`);
        }
    }

    if (actions['initial']) {
        activeAction = actions['initial'];
        activeAction.play();
        currentActionName = "initial";
        document.getElementById('current-action').innerText = "待机";
        hasDetectedGesture = false;
    }
}

// --- 5. Scene Setup ---
function initThreeJS() {
    clock = new THREE.Clock();
    scene = new THREE.Scene();
    const aspect = window.innerWidth / window.innerHeight;
    const frustumSize = 5.5;
    camera = new THREE.OrthographicCamera(
        frustumSize * aspect / -2,
        frustumSize * aspect / 2,
        frustumSize / 2,
        frustumSize / -2,
        0.1,
        100
    );
    camera.position.set(0, 0, 5);
    
    if (audioListener) camera.add(audioListener);
    camera.lookAt(0, 0, 0);

    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setClearColor(0x000000);
    document.getElementById('scene-container').appendChild(renderer.domElement);

    const rectLight = new THREE.RectAreaLight(0xfff0dd, 1.5, 20, 15);
    rectLight.position.set(0, 0, 5); 
    rectLight.lookAt(0, 0, 0);
    scene.add(rectLight);

    scene.add(new THREE.AmbientLight(0xffffff, 0.5));

    const bgTexture = new THREE.TextureLoader().load('./background.jpg');
    const dist = 10.5; 
    const planeHeight = frustumSize;
    const planeWidth = planeHeight * aspect;

    screen = new THREE.Mesh(
        new THREE.PlaneGeometry(planeWidth, planeHeight),
        new THREE.MeshBasicMaterial({ map: bgTexture })
    );
    screen.position.set(0, 0, -2.5);
    scene.add(screen);

    window.addEventListener('resize', () => {
        const newAspect = window.innerWidth / window.innerHeight;
        camera.left = frustumSize * newAspect / -2;
        camera.right = frustumSize * newAspect / 2;
        camera.top = frustumSize / 2;
        camera.bottom = frustumSize / -2;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
        screen.geometry = new THREE.PlaneGeometry(frustumSize * newAspect, frustumSize);
    });
}

// --- 6. MediaPipe Configuration ---
async function initMediaPipe() {
    try {
        const vision = await FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/wasm");
        handLandmarker = await HandLandmarker.createFromOptions(vision, {
            baseOptions: { 
                modelAssetPath: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task", 
                delegate: "GPU" 
            },
            runningMode: "VIDEO", numHands: 2
        });

        const stream = await navigator.mediaDevices.getUserMedia({ 
            video: { width: 640, height: 480 } 
        }).catch(() => {
            throw new Error("Camera access denied. Please check permissions.");
        });
        video.srcObject = stream;
    } catch (e) {
        throw e; 
    }
}

// --- 7. Gesture Detection ---
function detectGestureForHand(hand) {
    const getDist = (p1, p2) => Math.sqrt((p1.x-p2.x)**2 + (p1.y-p2.y)**2);

    const d = {
        thumb: getDist(hand[4], hand[0]),
        index: getDist(hand[8], hand[0]),
        middle: getDist(hand[12], hand[0]),
        ring: getDist(hand[16], hand[0]),
        pinky: getDist(hand[20], hand[0])
    };

    const threshold = 0.20;
    const bent = 0.18;
    
    const indexExtended = d.index > threshold;
    const middleExtended = d.middle > threshold;
    const ringExtended = d.ring > threshold;
    const pinkyExtended = d.pinky > threshold;
    
    const indexBent = d.index < bent;
    const middleBent = d.middle < bent;
    const ringBent = d.ring < bent;
    const pinkyBent = d.pinky < bent;
    
    // 拳头：所有手指弯曲（更严格的判断）
    if (indexBent && middleBent && ringBent && pinkyBent) return "拳头";
    
    // 捏合：拇指和食指距离 < 0.06，且食指不完全弯曲
    if (getDist(hand[4], hand[8]) < 0.06 && !indexBent) return "捏合";
    
    // 五指：所有手指伸展
    if (indexExtended && middleExtended && ringExtended && pinkyExtended) return "五指";
    
    // 横一/竖一：食指伸展，其他手指弯曲
    if (indexExtended && middleBent && ringBent && pinkyBent) {
        const indexDeltaX = Math.abs(hand[8].x - hand[5].x);
        const indexDeltaY = Math.abs(hand[8].y - hand[5].y);
        if (indexDeltaX > indexDeltaY) return "横一";
        else return "竖一";
    }
    
    // 倒二：食指和中指弯曲，无名指和小指伸展
    if (indexBent && middleBent && ringExtended && pinkyExtended) return "倒二";

    return "无";
}

function detectGestures(results) {
    if (!results.landmarks || results.landmarks.length === 0) return "无";
    return detectGestureForHand(results.landmarks[0]);
}

// --- 8. Draw Hand Landmarks ---
function drawHandLandmarks(results) {
    const video = document.getElementById('webcam-video');
    if (!video) return;
    
    let canvas = document.getElementById('landmarks-canvas');
    if (!canvas) {
        canvas = document.createElement('canvas');
        canvas.id = 'landmarks-canvas';
        canvas.style.position = 'absolute';
        canvas.style.top = '0';
        canvas.style.left = '0';
        canvas.style.pointerEvents = 'none';
        canvas.style.width = '100%';
        canvas.style.height = '100%';
        video.parentElement.appendChild(canvas);
    }
    
    const rect = video.getBoundingClientRect();
    canvas.width = rect.width;
    canvas.height = rect.height;
    
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    
    // 绘制分界线（2/5 位置）
    const dividerY = canvas.height * 2 / 5;
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, dividerY);
    ctx.lineTo(canvas.width, dividerY);
    ctx.stroke();
    ctx.setLineDash([]);
    
    if (results.landmarks && results.landmarks.length > 0) {
        const connections = [
            [0, 1], [1, 2], [2, 3], [3, 4],
            [0, 5], [5, 6], [6, 7], [7, 8],
            [0, 9], [9, 10], [10, 11], [11, 12],
            [0, 13], [13, 14], [14, 15], [15, 16],
            [0, 17], [17, 18], [18, 19], [19, 20]
        ];
        
        results.landmarks.forEach((hand, index) => {
            const handCenter = (hand[0].y + hand[9].y) / 2;
            const isActionHand = handCenter < 2/5; // 上半部分（2/5）
            const isPositionHand = handCenter > 2/5; // 下半部分（3/5）
            
            ctx.strokeStyle = isPositionHand ? '#00b3ffbf' : '#ff6b00bf';
            ctx.fillStyle = isPositionHand ? '#00ff73de' : '#ffaa00de';
            ctx.lineWidth = isPositionHand ? 2 : 1;
            
            connections.forEach(([start, end]) => {
                ctx.beginPath();
                ctx.moveTo(hand[start].x * canvas.width, hand[start].y * canvas.height);
                ctx.lineTo(hand[end].x * canvas.width, hand[end].y * canvas.height);
                ctx.stroke();
            });
            
            hand.forEach(landmark => {
                const x = landmark.x * canvas.width;
                const y = landmark.y * canvas.height;
                ctx.beginPath();
                ctx.arc(x, y, isPositionHand ? 4 : 3, 0, 2 * Math.PI);
                ctx.fill();
            });
        });
    }
}

// --- 8. Animation Loop ---
function animate() {
    requestAnimationFrame(animate);
    const delta = clock.getDelta();

    if (handLandmarker && video.readyState >= 2) {
        const results = handLandmarker.detectForVideo(video, performance.now());
        drawHandLandmarks(results);
        
        let positionHand = null;
        let actionHand = null;
        
        if (results.landmarks && results.landmarks.length > 0) {
            if (handDetectedTime === 0) {
                handDetectedTime = performance.now();
            }
            
            results.landmarks.forEach(hand => {
                const handCenter = (hand[0].y + hand[9].y) / 2;
                if (handCenter > 2/5) {
                    // 下半部分（3/5）只有捏拳时才控制位置
                    const gesture = detectGestureForHand(hand);
                    if (gesture === "拳头") {
                        positionHand = hand;
                    }
                } else if (handCenter < 2/5) {
                    actionHand = hand; // 上半部分（2/5）控制动作
                }
            });
        }
        
        const currentTime = performance.now();
        const hasDelayPassed = handDetectedTime > 0 && (currentTime - handDetectedTime) >= HAND_DETECTION_DELAY;
        
        if (hasDelayPassed) {
            if (positionHand) {
                const palmCenter = {
                    x: (positionHand[0].x + positionHand[9].x) / 2,
                    y: (positionHand[0].y + positionHand[9].y) / 2
                };
                
                const targetX = ((1 - palmCenter.x) - 0.5) * 10;
                const targetY = -((palmCenter.y - 0.5) * 4);
                
                if (model) {
                    model.position.x += (targetX - model.position.x) * 5 * delta;
                    model.position.y += (targetY - model.position.y) * 5 * delta;
                }
                
                document.getElementById('current-gesture').innerText = "已检测";
            } else {
                document.getElementById('current-gesture').innerText = "未检测";
                // 位置手消失后，保持当前位置
            }
            
            if (actionHand) {
                const gesture = detectGestureForHand(actionHand);
                
                if (gesture !== "无") {
                    hasDetectedGesture = true;
                    if (gesture === lastGesture) {
                        const currentTime = performance.now();
                        if (currentTime - gestureChangeTime >= GESTURE_CHANGE_DELAY) {
                            gestureCount++;
                            if (gestureCount >= SMOOTH_THRESHOLD) {
                                const targetAction = GESTURE_TO_ACTION[gesture];
                                if (targetAction) fadeToAction(targetAction);
                                
                                const gestureName = GESTURE_DISPLAY_NAMES[gesture] || gesture;
                                const actionName = ACTION_DISPLAY_NAMES[targetAction] || targetAction;
                                document.getElementById('current-action').innerText = `${gestureName} → ${actionName}`;
                            }
                        }
                    } else {
                        lastGesture = gesture;
                        gestureCount = 1;
                        gestureChangeTime = performance.now();
                    }
                } else {
                    lastGesture = "";
                    gestureCount = 0;
                    // 手势消失后，保持当前动作
                    if (!hasDetectedGesture && currentActionName !== "initial" && actions['initial']) {
                        fadeToAction("initial");
                        document.getElementById('current-action').innerText = "待机";
                    }
                }
            } else {
                lastGesture = "";
                gestureCount = 0;
                // 手势消失后，保持当前动作
                if (!hasDetectedGesture && currentActionName !== "initial" && actions['initial']) {
                    fadeToAction("initial");
                    document.getElementById('current-action').innerText = "待机";
                }
            }
        } else {
            document.getElementById('current-gesture').innerText = "准备中...";
            document.getElementById('current-action').innerText = "---";
        }
    }

    if (mixer) mixer.update(delta);
    renderer.render(scene, camera);
}

function fadeToAction(name) {
    if (name === currentActionName || !actions[name]) return;
    if (activeAction) activeAction.fadeOut(0.3);
    activeAction = actions[name];
    activeAction.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).fadeIn(0.3).play();
    currentActionName = name;
}