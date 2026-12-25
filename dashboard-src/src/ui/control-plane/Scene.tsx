// The 3D control plane scene.
//
// Every visible state comes from @osa/world-protocol. A station lights up
// because the runtime recorded AGENT_STARTED; a transfer flies because it
// recorded HANDOFF_CREATED; the core turns green because a verification event
// resolved. Timers here interpolate motion only — they never decide what
// happened.
import { Suspense, useMemo, useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Html, OrbitControls } from "@react-three/drei";
import { Bloom, EffectComposer } from "@react-three/postprocessing";
import * as THREE from "three";
import {
  ANCHOR_LABEL,
  EXECUTION_LABEL,
  PROOF_LABEL,
  type WorldState,
} from "./world";

const STATION_RADIUS = 9.4;
const IDLE_RADIUS = 4.4;
const CORE = new THREE.Vector3(0, 6.5, 0);
const HANDOFF_MS = 1500;

const STATIONS: THREE.Vector3[] = [
  new THREE.Vector3(0, 0, -STATION_RADIUS),
  new THREE.Vector3(-STATION_RADIUS, 0, 0),
  new THREE.Vector3(STATION_RADIUS, 0, 0),
  new THREE.Vector3(0, 0, STATION_RADIUS),
];

const FALLBACK: Record<string, string> = {
  void: "#03080b",
  line2: "#1d3f47",
  brand: "#36f0e4",
  cyan: "#75a9ff",
  hero: "#8cfbf4",
  ok: "#68f79a",
  warn: "#f4bd56",
  bad: "#ff5d68",
};

/**
 * Theme token as a hex string three.js can parse.
 *
 * The design tokens are space-separated CSS Color 4 triplets (`rgb(5 13 23)`),
 * which THREE.Color does not understand — it would silently stay white and wash
 * the scene out. Parse the triplet ourselves, and fall back to a readable dark
 * value when the variable is not defined at all.
 */
const color = (name: string): string => {
  const raw =
    typeof document !== "undefined"
      ? getComputedStyle(document.documentElement).getPropertyValue(`--${name}-rgb`).trim()
      : "";
  if (!raw) return FALLBACK[name] ?? "#7f8ea6";
  const parts = raw.match(/[\d.]+/g);
  if (!parts || parts.length < 3) return FALLBACK[name] ?? "#7f8ea6";
  const hex = parts
    .slice(0, 3)
    .map((value) => Math.max(0, Math.min(255, Math.round(Number(value)))).toString(16).padStart(2, "0"))
    .join("");
  return `#${hex}`;
};

/** Labels live in the DOM above the canvas and carry their own styling. */
function labelStyle(accent: string): React.CSSProperties {
  return {
    display: "grid",
    gap: 2,
    whiteSpace: "nowrap",
    padding: "4px 9px",
    border: `1px solid ${accent}`,
    background: "rgba(3, 10, 13, 0.82)",
    color: "#eef9fa",
    font: '500 11px/1.35 "IBM Plex Mono", "Geist Mono", ui-monospace, monospace',
    letterSpacing: "0.12em",
    textTransform: "uppercase",
    userSelect: "none",
  };
}

function stationPoint(index: number | null): THREE.Vector3 {
  if (index === null || index < 0 || index >= STATIONS.length) return CORE.clone();
  return STATIONS[index].clone().setY(1.5);
}

function workPoint(index: number): THREE.Vector3 {
  return STATIONS[index].clone().multiplyScalar((STATION_RADIUS - 2.3) / STATION_RADIUS);
}

function idlePoint(index: number): THREE.Vector3 {
  return STATIONS[index].clone().normalize().multiplyScalar(IDLE_RADIUS);
}

function Arena() {
  const pillars = useMemo(
    () =>
      Array.from({ length: 14 }, (_, index) => {
        const angle = (index / 14) * Math.PI * 2;
        const radius = STATION_RADIUS + 13.5;
        return new THREE.Vector3(Math.cos(angle) * radius, 0, Math.sin(angle) * radius);
      }),
    []
  );
  const line = color("line2");
  const brand = color("brand");
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, 0]} receiveShadow>
        <circleGeometry args={[STATION_RADIUS + 4.4, 72]} />
        <meshStandardMaterial color="#0a1e24" roughness={0.62} metalness={0.45} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.35, 0]}>
        <circleGeometry args={[130, 64]} />
        <meshStandardMaterial color="#050e12" roughness={1} metalness={0.1} />
      </mesh>
      {[3.2, 5.6, STATION_RADIUS + 1.6, STATION_RADIUS + 4.1].map((radius, index) => (
        <mesh key={radius} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.015 + index * 0.004, 0]}>
          <ringGeometry args={[radius - 0.045, radius, 96]} />
          <meshBasicMaterial color={line} transparent opacity={index === 3 ? 0.85 : 0.42} />
        </mesh>
      ))}
      {[0, 1, 2, 3].map((index) => (
        <mesh key={index} rotation={[-Math.PI / 2, 0, (index * Math.PI) / 2]} position={[0, 0.012, 0]}>
          <planeGeometry args={[0.06, STATION_RADIUS * 2 + 2]} />
          <meshBasicMaterial color={line} transparent opacity={0.3} />
        </mesh>
      ))}
      {pillars.map((position, index) => (
        <group key={index} position={position}>
          <mesh position={[0, 2.6, 0]} castShadow>
            <cylinderGeometry args={[0.26, 0.34, 5.2, 8]} />
            <meshStandardMaterial color="#0b1c21" roughness={0.55} metalness={0.5} />
          </mesh>
          <mesh position={[0, 5.32, 0]}>
            <cylinderGeometry args={[0.4, 0.4, 0.16, 8]} />
            <meshStandardMaterial color={line} emissive={brand} emissiveIntensity={0.45} roughness={0.4} />
          </mesh>
        </group>
      ))}
      <gridHelper args={[140, 70, line, "#081418"]} position={[0, -0.34, 0]} />
    </group>
  );
}

function Station({ station, accent }: { station: WorldState["stations"][number]; accent: string }) {
  const avatar = useRef<THREE.Group>(null);
  const column = useRef<THREE.Mesh>(null);
  const position = STATIONS[station.index];
  const work = useMemo(() => workPoint(station.index), [station.index]);
  const idle = useMemo(() => idlePoint(station.index), [station.index]);
  const engaged = station.status === "WORKING" || station.status === "ASSIGNED";

  useFrame((frame, delta) => {
    if (avatar.current) {
      const target = engaged ? work : idle;
      avatar.current.position.x = THREE.MathUtils.damp(avatar.current.position.x, target.x, 2.2, delta);
      avatar.current.position.z = THREE.MathUtils.damp(avatar.current.position.z, target.z, 2.2, delta);
      avatar.current.position.y = Math.abs(Math.sin(frame.clock.elapsedTime * 2.4 + station.index)) * 0.05;
      avatar.current.lookAt(engaged ? position.x : 0, 0.95, engaged ? position.z : 0);
    }
    if (column.current) {
      const material = column.current.material as THREE.MeshBasicMaterial;
      const target =
        station.status === "WORKING" ? 0.1 + Math.abs(Math.sin(frame.clock.elapsedTime * 2.6)) * 0.08 : 0.02;
      material.opacity = THREE.MathUtils.damp(material.opacity, target, 3, delta);
    }
  });

  return (
    <group>
      <group position={position}>
        <mesh position={[0, 0.3, 0]} receiveShadow castShadow>
          <cylinderGeometry args={[1.35, 1.5, 0.6, 6]} />
          <meshStandardMaterial color="#0a1a20" roughness={0.55} metalness={0.55} />
        </mesh>
        <mesh position={[0, 1.02, 0]} rotation={[-Math.PI / 2.6, 0, 0]}>
          <planeGeometry args={[1.8, 1.0]} />
          <meshBasicMaterial color={accent} transparent opacity={0.16} side={THREE.DoubleSide} />
        </mesh>
        <mesh position={[0, 0.62, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[1.08, 1.3, 42]} />
          <meshBasicMaterial color={accent} transparent opacity={0.5} />
        </mesh>
        <mesh ref={column} position={[0, 2.6, 0]}>
          <cylinderGeometry args={[0.32, 0.52, 3.8, 18, 1, true]} />
          <meshBasicMaterial color={accent} transparent opacity={0.02} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
        <pointLight
          position={[0, 1.7, 0]}
          color={accent}
          intensity={station.status === "WORKING" ? 3.2 : 0.9}
          distance={7}
        />
        <Html position={[0, 2.85, 0]} center distanceFactor={19} zIndexRange={[15, 0]}>
          <span style={{ ...labelStyle(accent), textAlign: "center" }}>
            <b style={{ letterSpacing: "0.2em", fontWeight: 600 }}>STANOWISKO 0{station.index + 1}</b>
            <span style={{ color: accent, fontSize: 10 }}>{station.role ?? "WOLNE"}</span>
            <span style={{ color: "#8fa6ad", fontSize: 9 }}>{station.agent_id ?? "oczekuje na runtime"}</span>
          </span>
        </Html>
      </group>

      <group ref={avatar} position={[idle.x, 0, idle.z]}>
        <mesh position={[0, 0.72, 0]} castShadow>
          <capsuleGeometry args={[0.24, 0.64, 6, 14]} />
          <meshStandardMaterial color="#12272e" roughness={0.6} metalness={0.35} />
        </mesh>
        <mesh position={[0, 1.34, 0]} castShadow>
          <sphereGeometry args={[0.21, 18, 14]} />
          <meshStandardMaterial color="#183a44" roughness={0.45} metalness={0.4} />
        </mesh>
        <mesh position={[0, 1.34, 0.18]}>
          <sphereGeometry args={[0.07, 12, 10]} />
          <meshBasicMaterial color={accent} />
        </mesh>
        <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.3, 0.42, 24]} />
          <meshBasicMaterial color={accent} transparent opacity={0.6} />
        </mesh>
      </group>
    </group>
  );
}

function Handoff({ handoff, accent }: { handoff: WorldState["handoffs"][number]; accent: string }) {
  const carrier = useRef<THREE.Mesh>(null);
  const born = useRef(performance.now());

  const curve = useMemo(() => {
    const from = stationPoint(handoff.from_station);
    const to = handoff.to_core ? CORE.clone() : stationPoint(handoff.to_station);
    const middle = from.clone().lerp(to, 0.5);
    middle.y += handoff.to_core ? 2.2 : 3.4;
    return new THREE.QuadraticBezierCurve3(from, middle, to);
  }, [handoff]);

  const trail = useMemo(() => {
    const geometry = new THREE.BufferGeometry().setFromPoints(curve.getPoints(34));
    const material = new THREE.LineBasicMaterial({
      color: new THREE.Color(accent),
      transparent: true,
      opacity: 0.5,
    });
    return new THREE.Line(geometry, material);
  }, [curve, accent]);

  useFrame(() => {
    const elapsed = performance.now() - born.current;
    const progress = Math.min(1, elapsed / HANDOFF_MS);
    const visible = elapsed < HANDOFF_MS + 320;
    if (carrier.current) {
      carrier.current.visible = visible;
      if (visible) {
        curve.getPoint(progress, carrier.current.position);
        carrier.current.rotation.x += 0.06;
        carrier.current.rotation.y += 0.04;
      }
    }
    trail.visible = visible;
    (trail.material as THREE.LineBasicMaterial).opacity = visible ? 0.55 * (1 - progress * 0.55) : 0;
  });

  return (
    <group>
      <primitive object={trail} />
      <mesh ref={carrier}>
        <boxGeometry args={[0.34, 0.34, 0.34]} />
        <meshStandardMaterial color="#0a2027" emissive={accent} emissiveIntensity={1.6} roughness={0.2} metalness={0.7} />
      </mesh>
    </group>
  );
}

function ProofCore({ world }: { world: WorldState }) {
  const core = useRef<THREE.Mesh>(null);
  const ringA = useRef<THREE.Mesh>(null);
  const ringB = useRef<THREE.Mesh>(null);

  const accent =
    world.proof === "VERIFIED"
      ? color("ok")
      : world.proof === "FAILED"
        ? color("bad")
        : world.proof === "PENDING"
          ? color("warn")
          : color("line2");

  useFrame((frame, delta) => {
    const t = frame.clock.elapsedTime;
    if (core.current) {
      core.current.rotation.y += delta * 0.4;
      core.current.rotation.x += delta * 0.15;
      core.current.scale.setScalar(world.proof === "PENDING" ? 1 + Math.sin(t * 3.4) * 0.09 : 1);
    }
    if (ringA.current) ringA.current.rotation.z += delta * (world.proof === "PENDING" ? 1.3 : 0.4);
    if (ringB.current) ringB.current.rotation.x -= delta * (world.proof === "PENDING" ? 0.9 : 0.25);
  });

  return (
    <group position={CORE}>
      <mesh ref={core}>
        <icosahedronGeometry args={[0.92, 1]} />
        <meshStandardMaterial
          color="#08181d"
          emissive={accent}
          emissiveIntensity={0.7}
          roughness={0.25}
          metalness={0.8}
          flatShading
        />
      </mesh>
      <mesh ref={ringA} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[1.7, 0.026, 8, 80]} />
        <meshBasicMaterial color={accent} transparent opacity={0.85} />
      </mesh>
      <mesh ref={ringB} rotation={[0, 0, Math.PI / 3]}>
        <torusGeometry args={[2.25, 0.015, 8, 80]} />
        <meshBasicMaterial color={accent} transparent opacity={0.5} />
      </mesh>
      {/* An anchored run earns a third ring. Only a finalized readback sets it. */}
      {world.anchor === "ANCHORED" && (
        <mesh rotation={[Math.PI / 2.4, 0, 0]}>
          <torusGeometry args={[2.85, 0.03, 8, 90]} />
          <meshBasicMaterial color={color("hero")} transparent opacity={0.75} />
        </mesh>
      )}
      <pointLight color={accent} intensity={7} distance={17} />
      <Html position={[0, 2.95, 0]} center distanceFactor={20} zIndexRange={[22, 0]}>
        <span style={{ ...labelStyle(accent), textAlign: "center" }}>
          <b style={{ letterSpacing: "0.2em", fontWeight: 600 }}>OSA PROOF CORE</b>
          <span style={{ color: "#8fa6ad", fontSize: 10 }}>WYKONANIE · {EXECUTION_LABEL[world.execution]}</span>
          <span style={{ color: accent, fontSize: 10 }}>WERYFIKACJA · {PROOF_LABEL[world.proof]}</span>
          <span style={{ color: "#8fa6ad", fontSize: 9.5 }}>ŁAŃCUCH · {ANCHOR_LABEL[world.anchor]}</span>
        </span>
      </Html>
    </group>
  );
}

export interface ControlPlaneSceneProps {
  world: WorldState;
  quality: "high" | "balanced";
  controlsRef: React.MutableRefObject<{ reset: () => void } | null>;
}

export default function ControlPlaneScene({ world, quality, controlsRef }: ControlPlaneSceneProps) {
  const high = quality === "high";
  const brand = color("brand");
  const accentFor = (status: WorldState["stations"][number]["status"]) =>
    status === "WORKING"
      ? color("brand")
      : status === "DONE"
        ? color("ok")
        : status === "FAILED"
          ? color("bad")
          : status === "ASSIGNED"
            ? color("cyan")
            : color("line2");

  return (
    <Canvas
      shadows={high}
      dpr={high ? [1, 1.75] : [1, 1.1]}
      gl={{ antialias: high, powerPreference: "high-performance" }}
      camera={{ position: [0, 18.5, 25.5], fov: 42, near: 0.1, far: 300 }}
      onCreated={({ gl, scene }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.05;
        scene.background = new THREE.Color(color("void"));
        scene.fog = new THREE.Fog(color("void"), 40, 130);
      }}
    >
      <Suspense fallback={null}>
        <ambientLight intensity={0.38} color="#3f7f8c" />
        <hemisphereLight args={["#1d4e5a", "#03080b", 0.5]} />
        <directionalLight
          position={[12, 18, -10]}
          intensity={0.85}
          color="#77d7ff"
          castShadow={high}
          shadow-mapSize={[1024, 1024]}
        />
        <spotLight position={[-14, 16, 12]} angle={0.7} penumbra={0.9} intensity={42} color={brand} distance={70} />

        <Arena />
        {world.stations.map((station) => (
          <Station key={station.index} station={station} accent={accentFor(station.status)} />
        ))}
        <ProofCore world={world} />
        {world.handoffs.slice(-6).map((handoff) => (
          <Handoff key={handoff.id} handoff={handoff} accent={brand} />
        ))}

        {high && (
          <EffectComposer enableNormalPass={false}>
            <Bloom intensity={0.42} luminanceThreshold={0.36} luminanceSmoothing={0.6} mipmapBlur />
          </EffectComposer>
        )}

        <OrbitControls
          ref={controlsRef as never}
          makeDefault
          enablePan={false}
          minDistance={11}
          maxDistance={52}
          maxPolarAngle={Math.PI / 2.12}
          target={[0, 2.0, 0]}
          enableDamping
          dampingFactor={0.08}
        />
      </Suspense>
    </Canvas>
  );
}
