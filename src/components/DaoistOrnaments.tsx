import { useEffect, useId, useRef, useState } from 'react';
import type { FiveElement } from '../types';

/**
 * Xiantian Bagua (先天八卦) in traditional South-up LuoPan order.
 * Bits represent [outer, middle, inner] yao: 1 = Yang (solid), 0 = Yin (broken).
 */
const BAGUA_TRIGRAMS = [
  { name: '乾', angle: 0, lines: [1, 1, 1] },
  { name: '巽', angle: 45, lines: [1, 1, 0] },
  { name: '坎', angle: 90, lines: [0, 1, 0] },
  { name: '艮', angle: 135, lines: [1, 0, 0] },
  { name: '坤', angle: 180, lines: [0, 0, 0] },
  { name: '震', angle: 225, lines: [0, 0, 1] },
  { name: '离', angle: 270, lines: [1, 0, 1] },
  { name: '兑', angle: 315, lines: [0, 1, 1] },
] as const;

const EARTHLY_BRANCHES = [
  '午', '未', '申', '酉', '戌', '亥', '子', '丑', '寅', '卯', '辰', '巳',
] as const;

const HEAVENLY_STEMS = [
  '甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸',
] as const;

const ELEMENT_NODES: Array<{
  element: FiveElement;
  angle: number;
  color: string;
  glow: string;
  direction: string;
  generates: FiveElement;
  generatedBy: FiveElement;
  controls: FiveElement;
  controlledBy: FiveElement;
}> = [
  {
    element: '火',
    angle: -90,
    color: 'var(--el-fire)',
    glow: 'rgba(224, 104, 82, 0.34)',
    direction: '南',
    generates: '土',
    generatedBy: '木',
    controls: '金',
    controlledBy: '水',
  },
  {
    element: '土',
    angle: -18,
    color: 'var(--el-earth)',
    glow: 'rgba(215, 171, 91, 0.34)',
    direction: '中',
    generates: '金',
    generatedBy: '火',
    controls: '水',
    controlledBy: '木',
  },
  {
    element: '金',
    angle: 54,
    color: 'var(--el-metal)',
    glow: 'rgba(223, 217, 198, 0.28)',
    direction: '西',
    generates: '水',
    generatedBy: '土',
    controls: '木',
    controlledBy: '火',
  },
  {
    element: '水',
    angle: 126,
    color: 'var(--el-water)',
    glow: 'rgba(92, 158, 194, 0.34)',
    direction: '北',
    generates: '木',
    generatedBy: '金',
    controls: '火',
    controlledBy: '土',
  },
  {
    element: '木',
    angle: 198,
    color: 'var(--el-wood)',
    glow: 'rgba(94, 180, 138, 0.34)',
    direction: '东',
    generates: '火',
    generatedBy: '水',
    controls: '土',
    controlledBy: '金',
  },
];

export function TaijiEmblem({
  className = '',
  size = 24,
}: {
  className?: string;
  size?: number;
}) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      height={size}
      viewBox="0 0 64 64"
      width={size}
    >
      <circle cx="32" cy="32" r="29" stroke="currentColor" strokeOpacity="0.85" strokeWidth="1.8" />
      <path
        d="M32 3 A29 29 0 0 1 32 61 A14.5 14.5 0 0 1 32 32 A14.5 14.5 0 0 0 32 3 Z"
        fill="currentColor"
        fillOpacity="0.92"
      />
      <circle cx="32" cy="17.5" fill="var(--obsidian, #0b0f11)" r="4.2" />
      <circle cx="32" cy="46.5" fill="currentColor" r="4.2" />
    </svg>
  );
}

export function BrandSeal() {
  const sealGradId = useId();
  return (
    <span className="brandMark" aria-hidden="true">
      <svg fill="none" height="44" viewBox="0 0 48 48" width="44">
        <rect
          fill={`url(#${sealGradId})`}
          height="42"
          rx="4"
          stroke="#e5c782"
          strokeOpacity="0.72"
          strokeWidth="1.2"
          width="42"
          x="3"
          y="3"
        />
        <rect
          height="36"
          rx="2"
          stroke="#f5dfb0"
          strokeDasharray="2 1.5"
          strokeOpacity="0.55"
          strokeWidth="0.75"
          width="36"
          x="6"
          y="6"
        />
        <circle cx="24" cy="24" r="13.5" stroke="#f5dfb0" strokeOpacity="0.52" strokeWidth="0.9" />
        <path
          d="M24 12.5 A11.5 11.5 0 0 1 24 35.5 A5.75 5.75 0 0 1 24 24 A5.75 5.75 0 0 0 24 12.5 Z"
          fill="#fbf1dc"
          fillOpacity="0.9"
        />
        <circle cx="24" cy="18.25" fill="#9e2a1e" r="1.9" />
        <circle cx="24" cy="29.75" fill="#fbf1dc" r="1.9" />
        <defs>
          <linearGradient id={sealGradId} x1="3" x2="45" y1="3" y2="45" gradientUnits="userSpaceOnUse">
            <stop stopColor="#b83424" />
            <stop offset="1" stopColor="#7a1f16" />
          </linearGradient>
        </defs>
      </svg>
    </span>
  );
}

export function BaguaCompass({
  className = '',
  variant = 'hero',
  activeBranch,
}: {
  className?: string;
  variant?: 'hero' | 'subtle' | 'lower';
  activeBranch?: string;
}) {
  const compassAuraId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [offscreen, setOffscreen] = useState(false);

  useEffect(() => {
    const node = containerRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) setOffscreen(!entry.isIntersecting);
      },
      { rootMargin: '120px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      aria-hidden="true"
      className={`baguaCompass baguaCompass--${variant} ${className}`.trim()}
      data-offscreen={offscreen ? 'true' : undefined}
      ref={containerRef}
    >
      <svg fill="none" viewBox="0 0 600 600">
        <defs>
          <radialGradient id={compassAuraId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="var(--gold)" stopOpacity="0.18" />
            <stop offset="48%" stopColor="var(--jade)" stopOpacity="0.06" />
            <stop offset="100%" stopColor="var(--obsidian)" stopOpacity="0" />
          </radialGradient>
        </defs>

        <circle cx="300" cy="300" fill={`url(#${compassAuraId})`} r="292" />

        {/* Outer celestial ticks & Heavenly Stems ring */}
        <g className="compassRing compassRing--outer">
          <circle cx="300" cy="300" r="284" stroke="var(--gold)" strokeOpacity="0.18" strokeWidth="1" />
          <circle
            cx="300"
            cy="300"
            r="272"
            stroke="var(--gold)"
            strokeDasharray="2 7"
            strokeOpacity="0.34"
            strokeWidth="1"
          />
          <circle cx="300" cy="300" r="236" stroke="var(--gold)" strokeOpacity="0.22" strokeWidth="1" />

          {Array.from({ length: 24 }, (_, idx) => {
            const angle = idx * 15;
            return (
              <line
                key={angle}
                stroke="var(--gold)"
                strokeOpacity={idx % 3 === 0 ? '0.45' : '0.2'}
                strokeWidth={idx % 3 === 0 ? '1.3' : '0.8'}
                transform={`rotate(${angle} 300 300)`}
                x1="300"
                x2="300"
                y1="20"
                y2={idx % 3 === 0 ? '36' : '29'}
              />
            );
          })}

          {HEAVENLY_STEMS.map((stem, index) => {
            const angle = index * 36;
            return (
              <g key={stem} transform={`rotate(${angle} 300 300)`}>
                <text
                  fill="var(--gold-bright)"
                  fillOpacity="0.48"
                  fontFamily="var(--serif)"
                  fontSize="14"
                  textAnchor="middle"
                  x="300"
                  y="54"
                >
                  {stem}
                </text>
              </g>
            );
          })}
        </g>

        {/* Middle Earthly Branches ring with live current-hour highlight */}
        <g className="compassRing compassRing--middle">
          <circle cx="300" cy="300" r="228" stroke="var(--gold)" strokeOpacity="0.16" strokeWidth="0.9" />
          <circle cx="300" cy="300" r="184" stroke="var(--gold)" strokeOpacity="0.28" strokeWidth="1.1" />

          {EARTHLY_BRANCHES.map((branch, index) => {
            const angle = index * 30;
            const isCurrentHour = activeBranch === branch;
            return (
              <g key={branch} transform={`rotate(${angle} 300 300)`}>
                <line
                  stroke="var(--gold)"
                  strokeOpacity="0.18"
                  strokeWidth="0.8"
                  x1="300"
                  x2="300"
                  y1="72"
                  y2="116"
                  transform="rotate(15 300 300)"
                />
                {isCurrentHour ? (
                  <>
                    <circle
                      cx="300"
                      cy="95"
                      fill="var(--cinnabar)"
                      fillOpacity="0.28"
                      r="17"
                    />
                    <circle
                      cx="300"
                      cy="95"
                      r="13.5"
                      stroke="var(--gold-bright)"
                      strokeOpacity="0.92"
                      strokeWidth="1.3"
                    />
                  </>
                ) : null}
                <text
                  fill={isCurrentHour ? 'var(--ink-strong)' : 'var(--gold)'}
                  fillOpacity={isCurrentHour ? '1' : '0.66'}
                  fontFamily="var(--serif)"
                  fontSize={isCurrentHour ? '17' : '16'}
                  fontWeight={isCurrentHour ? '700' : '400'}
                  textAnchor="middle"
                  x="300"
                  y="101"
                >
                  {branch}
                </text>
              </g>
            );
          })}
        </g>

        {/* Inner Xiantian Bagua Trigram ring */}
        <g className="compassRing compassRing--inner">
          <circle cx="300" cy="300" r="176" stroke="var(--gold)" strokeOpacity="0.24" strokeWidth="0.9" />
          <circle cx="300" cy="300" r="96" stroke="var(--gold)" strokeOpacity="0.34" strokeWidth="1.2" />
          <circle
            cx="300"
            cy="300"
            r="86"
            stroke="var(--cinnabar)"
            strokeDasharray="3 5"
            strokeOpacity="0.45"
            strokeWidth="1"
          />

          {BAGUA_TRIGRAMS.map(({ name, angle, lines }) => (
            <g key={name} transform={`rotate(${angle} 300 300)`}>
              <line
                stroke="var(--gold)"
                strokeOpacity="0.18"
                strokeWidth="0.8"
                transform="rotate(22.5 300 300)"
                x1="300"
                x2="300"
                y1="124"
                y2="204"
              />
              {lines.map((isYang, lineIndex) => {
                const y = 138 + lineIndex * 11;
                if (isYang) {
                  return (
                    <line
                      key={lineIndex}
                      stroke="var(--gold-bright)"
                      strokeLinecap="round"
                      strokeOpacity="0.72"
                      strokeWidth="3.4"
                      x1="278"
                      x2="322"
                      y1={y}
                      y2={y}
                    />
                  );
                }
                return (
                  <g key={lineIndex}>
                    <line
                      stroke="var(--gold-bright)"
                      strokeLinecap="round"
                      strokeOpacity="0.72"
                      strokeWidth="3.4"
                      x1="278"
                      x2="296"
                      y1={y}
                      y2={y}
                    />
                    <line
                      stroke="var(--gold-bright)"
                      strokeLinecap="round"
                      strokeOpacity="0.72"
                      strokeWidth="3.4"
                      x1="304"
                      x2="322"
                      y1={y}
                      y2={y}
                    />
                  </g>
                );
              })}
              <text
                fill="var(--cinnabar)"
                fillOpacity="0.84"
                fontFamily="var(--serif)"
                fontSize="14"
                fontWeight="600"
                textAnchor="middle"
                x="300"
                y="194"
              >
                {name}
              </text>
            </g>
          ))}
        </g>

        {/* Center Taiji */}
        <g className="compassCenter">
          <circle cx="300" cy="300" fill="var(--paper)" r="68" stroke="var(--gold)" strokeOpacity="0.52" strokeWidth="1.5" />
          <path
            d="M300 242 A58 58 0 0 1 300 358 A29 29 0 0 1 300 300 A29 29 0 0 0 300 242 Z"
            fill="var(--gold)"
            fillOpacity="0.3"
          />
          <circle cx="300" cy="300" r="58" stroke="var(--gold)" strokeOpacity="0.45" strokeWidth="1" />
          <circle cx="300" cy="271" fill="var(--paper)" r="7.5" stroke="var(--gold)" strokeOpacity="0.55" strokeWidth="1.2" />
          <circle cx="300" cy="329" fill="var(--gold)" fillOpacity="0.55" r="7.5" />
        </g>
      </svg>
    </div>
  );
}

export function BigDipperConstellation({ className = '' }: { className?: string }) {
  const stars = [
    { x: 46, y: 42, label: '天枢', r: 3.1 },
    { x: 118, y: 24, label: '天璇', r: 2.6 },
    { x: 190, y: 58, label: '天玑', r: 2.6 },
    { x: 256, y: 88, label: '天权', r: 2.3 },
    { x: 334, y: 82, label: '玉衡', r: 3.2 },
    { x: 398, y: 122, label: '开阳', r: 2.8 },
    { x: 354, y: 174, label: '摇光', r: 3.0 },
  ];

  return (
    <svg
      aria-hidden="true"
      className={`bigDipper ${className}`.trim()}
      fill="none"
      viewBox="0 0 440 210"
    >
      <polyline
        points="46,42 118,24 190,58 256,88 334,82 398,122 354,174 256,88"
        stroke="var(--gold)"
        strokeDasharray="4 4"
        strokeOpacity="0.32"
        strokeWidth="1"
      />
      {stars.map((star) => (
        <g key={star.label}>
          <circle cx={star.x} cy={star.y} fill="var(--gold)" fillOpacity="0.2" r={star.r * 3.2} />
          <circle cx={star.x} cy={star.y} fill="var(--gold-bright)" r={star.r} />
        </g>
      ))}
    </svg>
  );
}

export function DaoistDivider({ label }: { label?: string }) {
  return (
    <div aria-hidden="true" className="daoistDivider">
      <span className="daoistDivider__line" />
      <span className="daoistDivider__crest">
        <span className="daoistDivider__diamond" />
        {label ? <em>{label}</em> : <TaijiEmblem size={16} />}
        <span className="daoistDivider__diamond" />
      </span>
      <span className="daoistDivider__line" />
    </div>
  );
}

export function FiveElementCycleDiagram({
  surfaceElements,
  hiddenElements,
  dayMasterElement,
  selectedElement,
  onSelectElement,
  onFilterNames,
}: {
  surfaceElements?: Record<FiveElement, number>;
  hiddenElements?: Record<FiveElement, number>;
  dayMasterElement?: FiveElement;
  selectedElement?: FiveElement | null;
  onSelectElement?: (element: FiveElement | null) => void;
  onFilterNames?: (element: FiveElement) => void;
}) {
  const [hoveredElement, setHoveredElement] = useState<FiveElement | null>(null);
  const focused = selectedElement ?? hoveredElement ?? null;

  const cx = 160;
  const cy = 152;
  const radius = 100;

  const points = ELEMENT_NODES.map((node) => {
    const rad = (node.angle * Math.PI) / 180;
    return {
      ...node,
      x: cx + Math.cos(rad) * radius,
      y: cy + Math.sin(rad) * radius,
      surface: surfaceElements?.[node.element],
      hidden: hiddenElements?.[node.element],
    };
  });

  const pointByElement = new Map(points.map((pt) => [pt.element, pt]));
  const focusedNode = focused ? pointByElement.get(focused) : undefined;
  const controlOrder = [0, 2, 4, 1, 3, 0];

  const handleToggle = (element: FiveElement) => {
    if (!onSelectElement) return;
    onSelectElement(selectedElement === element ? null : element);
  };

  return (
    <figure className="fiveElementDiagram" aria-label="交互式五行生克气象图">
      <svg fill="none" viewBox="0 0 320 304">
        {/* Outer generating circle */}
        <circle
          cx={cx}
          cy={cy}
          r={radius}
          stroke="var(--gold)"
          strokeOpacity="0.3"
          strokeWidth="1.2"
        />
        <circle
          cx={cx}
          cy={cy}
          r={radius + 14}
          stroke="var(--gold)"
          strokeDasharray="2 5"
          strokeOpacity="0.16"
          strokeWidth="0.9"
        />

        {/* Base controlling pentagram */}
        <polyline
          points={controlOrder
            .map((idx) => `${points[idx].x.toFixed(1)},${points[idx].y.toFixed(1)}`)
            .join(' ')}
          stroke="var(--gold)"
          strokeDasharray="3 4"
          strokeOpacity={focusedNode ? '0.12' : '0.24'}
          strokeWidth="1"
        />

        {/* Highlighted dynamic generating & controlling rays for focused element */}
        {focusedNode ? (() => {
          const genTarget = pointByElement.get(focusedNode.generates);
          const genSource = pointByElement.get(focusedNode.generatedBy);
          const ctrlTarget = pointByElement.get(focusedNode.controls);
          const ctrlSource = pointByElement.get(focusedNode.controlledBy);

          return (
            <g className="elementActiveRays">
              {genSource ? (
                <line
                  stroke="var(--jade)"
                  strokeOpacity="0.88"
                  strokeWidth="2.2"
                  x1={genSource.x}
                  x2={focusedNode.x}
                  y1={genSource.y}
                  y2={focusedNode.y}
                />
              ) : null}
              {genTarget ? (
                <line
                  stroke="var(--gold-bright)"
                  strokeOpacity="0.92"
                  strokeWidth="2.2"
                  x1={focusedNode.x}
                  x2={genTarget.x}
                  y1={focusedNode.y}
                  y2={genTarget.y}
                />
              ) : null}
              {ctrlTarget ? (
                <line
                  stroke="var(--cinnabar)"
                  strokeDasharray="5 3"
                  strokeOpacity="0.85"
                  strokeWidth="1.8"
                  x1={focusedNode.x}
                  x2={ctrlTarget.x}
                  y1={focusedNode.y}
                  y2={ctrlTarget.y}
                />
              ) : null}
              {ctrlSource ? (
                <line
                  stroke="var(--gold)"
                  strokeDasharray="2 4"
                  strokeOpacity="0.62"
                  strokeWidth="1.4"
                  x1={ctrlSource.x}
                  x2={focusedNode.x}
                  y1={ctrlSource.y}
                  y2={focusedNode.y}
                />
              ) : null}
            </g>
          );
        })() : null}

        {/* Center Taiji seal */}
        <circle cx={cx} cy={cy} fill="var(--paper-deep)" r="24" stroke="var(--gold)" strokeOpacity="0.34" strokeWidth="1" />
        <path
          d={`M${cx} ${cy - 17} A17 17 0 0 1 ${cx} ${cy + 17} A8.5 8.5 0 0 1 ${cx} ${cy} A8.5 8.5 0 0 0 ${cx} ${cy - 17} Z`}
          fill="var(--gold)"
          fillOpacity="0.32"
        />
        <circle cx={cx} cy={cy - 8.5} fill="var(--paper-deep)" r="2.4" />
        <circle cx={cx} cy={cy + 8.5} fill="var(--gold)" fillOpacity="0.6" r="2.4" />

        {/* Interactive five element orbs */}
        {points.map((point) => {
          const isDayMaster = dayMasterElement === point.element;
          const isFocused = focused === point.element;
          const total = (point.surface ?? 0) + (point.hidden ?? 0);
          return (
            <g
              aria-label={`${point.element}行，${surfaceElements ? `表层 ${point.surface ?? 0}，藏干 ${point.hidden ?? 0}` : point.direction}，点击查看生克联动`}
              aria-pressed={selectedElement === point.element}
              className={isFocused ? 'elementOrb isFocused' : 'elementOrb'}
              key={point.element}
              onClick={() => handleToggle(point.element)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  handleToggle(point.element);
                }
              }}
              onMouseEnter={() => setHoveredElement(point.element)}
              onMouseLeave={() => setHoveredElement(null)}
              role="button"
              tabIndex={0}
            >
              {isDayMaster || isFocused ? (
                <circle
                  cx={point.x}
                  cy={point.y}
                  r={isFocused ? '35' : '33'}
                  stroke={isFocused ? point.color : 'var(--gold-bright)'}
                  strokeDasharray={isFocused ? 'none' : '3 3'}
                  strokeOpacity={isFocused ? '0.92' : '0.78'}
                  strokeWidth={isFocused ? '1.6' : '1.2'}
                />
              ) : null}
              <circle
                cx={point.x}
                cy={point.y}
                fill={total > 0 || isFocused ? point.glow : 'rgba(18, 24, 26, 0.45)'}
                r="28"
              />
              <circle
                cx={point.x}
                cy={point.y}
                fill="var(--paper)"
                r="24"
                stroke={point.color}
                strokeOpacity={total > 0 || !surfaceElements || isFocused ? '0.95' : '0.42'}
                strokeWidth={isDayMaster || isFocused ? '2.2' : '1.4'}
              />
              <text
                fill={point.color}
                fontFamily="var(--calligraphy)"
                fontSize="18"
                fontWeight="600"
                textAnchor="middle"
                x={point.x}
                y={point.y + 1}
              >
                {point.element}
              </text>
              <text
                fill="var(--muted)"
                fontSize="10"
                textAnchor="middle"
                x={point.x}
                y={point.y + 16}
              >
                {surfaceElements
                  ? `${point.surface ?? 0}/${point.hidden ?? 0}`
                  : point.direction}
              </text>
            </g>
          );
        })}
      </svg>

      {focusedNode ? (
        <figcaption className="fiveElementCaption isActive">
          <span>
            <strong>{focusedNode.element}</strong> · 得{focusedNode.generatedBy}生 · 生{focusedNode.generates} · 克{focusedNode.controls} · 受{focusedNode.controlledBy}克
          </span>
          {onFilterNames ? (
            <button
              className="elementFilterLink"
              onClick={() => onFilterNames(focusedNode.element)}
              type="button"
            >
              按「{focusedNode.element}」寻名 →
            </button>
          ) : null}
        </figcaption>
      ) : (
        <figcaption className="fiveElementCaption">
          外圈相生 · 内星相克（点击任意五行可联动四柱与起名）
        </figcaption>
      )}
    </figure>
  );
}
