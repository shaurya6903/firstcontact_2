import React from 'react';
import type {
  LaunchSlipDay,
  SolverConstraints,
  TimeSeriesPoint,
} from '../science/types';

interface LaunchSlipMatrixProps {
  launchSlip30d: LaunchSlipDay[];
  timeSeries: TimeSeriesPoint[];
  activeHourIndex: number;
  constraints: SolverConstraints;
  onSelectEpochSlip: (slipDays: number) => void;
  onSelectHour: (hour: number) => void;
}

const VIABILITY_COLORS: Record<
  LaunchSlipDay['viability'],
  { bg: string; border: string; label: string; text: string }
> = {
  OPTIMAL: {
    bg: 'bg-[#ECFDF5] hover:bg-[#D1FAE5]',
    border: 'border-[#6EE7B7]',
    label: 'OPT',
    text: 'text-[#047857]',
  },
  MARGINAL: {
    bg: 'bg-[#FFFBEB] hover:bg-[#FEF3C7]',
    border: 'border-[#FCD34D]',
    label: 'MRG',
    text: 'text-[#B45309]',
  },
  CRITICAL: {
    bg: 'bg-[#FFF1F2] hover:bg-[#FFE4E6]',
    border: 'border-[#FDA4AF]',
    label: 'CRT',
    text: 'text-[#BE123C]',
  },
};

export const LaunchSlipMatrix: React.FC<LaunchSlipMatrixProps> = ({
  launchSlip30d,
  timeSeries,
  activeHourIndex,
  constraints,
  onSelectEpochSlip,
  onSelectHour,
}) => {
  const optimalDays = launchSlip30d.filter((d) => d.viability === 'OPTIMAL').length;

  // Build SVG polylines for Battery SoC (0..100%) and Surface Temp (25..400K)
  const chartW = 640;
  const chartH = 156;
  const padL = 36;
  const padR = 38;
  const padT = 14;
  const padB = 22;
  const innerW = chartW - padL - padR;
  const innerH = chartH - padT - padB;
  const maxIdx = Math.max(1, timeSeries.length - 1);

  const socPoints = timeSeries
    .map((pt, i) => {
      const x = padL + (i / maxIdx) * innerW;
      const y = padT + (1 - pt.batterySocPct / 100) * innerH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const tempPoints = timeSeries
    .map((pt, i) => {
      const x = padL + (i / maxIdx) * innerW;
      const normT = Math.max(0, Math.min(1, (pt.surfaceTempK - 20) / 380));
      const y = padT + (1 - normT) * innerH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const cursorX = padL + (activeHourIndex / maxIdx) * innerW;

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = ((e.clientX - rect.left) / rect.width) * chartW;
    const ratio = Math.max(0, Math.min(1, (clickX - padL) / innerW));
    onSelectHour(Math.round(ratio * maxIdx));
  };

  return (
    <section
      aria-label="30-Day Launch Slip Solver and Battery Cryogenic Telemetry"
      className="bg-white border border-[#D8E2F0] rounded p-4 flex flex-col gap-4"
    >
      {/* Part 1: 30-Day Inverse Launch-Slip Matrix */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
          <div>
            <h2 className="text-sm font-semibold text-[#0F172A]">
              Inverse 30-Day Launch-Slip Viability Matrix
            </h2>
            <p className="text-[11px] text-[#64748B]">
              Scans arrival scrub days (+0d to +29d) against {constraints.maxDarknessHrs}h darkness & {constraints.minCommsWindowHrs}h comms thresholds
            </p>
          </div>
          <span className="text-[11px] font-mono tabular-nums font-semibold text-[#059669]">
            {optimalDays} / 30 Optimal Windows
          </span>
        </div>

        <div className="grid grid-cols-6 sm:grid-cols-10 gap-1.5">
          {launchSlip30d.map((day) => {
            const style = VIABILITY_COLORS[day.viability];
            const isSelected = day.slipDays === constraints.epochOffsetDays;
            return (
              <button
                key={day.slipDays}
                type="button"
                onClick={() => onSelectEpochSlip(day.slipDays)}
                aria-pressed={isSelected}
                aria-label={`Launch slip day +${day.slipDays}: ${day.viability}, sun ${day.pSunPct}%, max darkness ${day.longestDarknessHrs}h`}
                className={`px-1.5 py-1.5 rounded border text-left transition-colors focus-visible:outline-2 focus-visible:outline-[#0284C7] ${
                  style.bg
                } ${
                  isSelected
                    ? 'border-[#2563EB] ring-2 ring-[#2563EB]/70'
                    : style.border
                }`}
              >
                <div className="flex items-center justify-between text-[10px] font-mono tabular-nums">
                  <span className="text-[#334155] font-medium">+{day.slipDays}d</span>
                  <span className={`font-semibold ${style.text}`}>{style.label}</span>
                </div>
                <div className="text-[10px] font-mono tabular-nums text-[#475569]">
                  {day.pSunPct.toFixed(0)}%
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Part 2: Dual-Axis Battery SoC & LRO Diviner Cryogenic Surface Temperature */}
      <div className="pt-3 border-t border-[#E2E8F0]">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <h3 className="text-xs font-semibold text-[#0F172A]">
            Battery State-of-Charge (%) & LRO Diviner Surface Temperature (K)
          </h3>
          <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums font-semibold">
            <span className="text-[#0284C7]">— Battery SoC</span>
            <span className="text-[#D97706]">— Surface Temp (27K–390K)</span>
          </div>
        </div>

        <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded p-2">
          <svg
            viewBox={`0 0 ${chartW} ${chartH}`}
            onClick={handleSvgClick}
            className="w-full h-36 cursor-pointer"
            role="img"
            aria-label="Battery State of Charge and LRO Diviner Surface Temperature over mission timeline"
          >
            {/* Gridlines */}
            {[0, 25, 50, 75, 100].map((pct) => {
              const y = padT + (1 - pct / 100) * innerH;
              return (
                <g key={pct}>
                  <line
                    x1={padL}
                    y1={y}
                    x2={padL + innerW}
                    y2={y}
                    stroke="#E2E8F0"
                    strokeWidth="1"
                  />
                  <text
                    x="4"
                    y={y + 3}
                    fill="#64748B"
                    fontSize="9"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {pct}%
                  </text>
                  <text
                    x={chartW - 33}
                    y={y + 3}
                    fill="#64748B"
                    fontSize="9"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {Math.round(20 + (pct / 100) * 380)}K
                  </text>
                </g>
              );
            })}

            {/* Surface Temp Curve */}
            <polyline
              fill="none"
              stroke="#D97706"
              strokeWidth="1.8"
              strokeOpacity="0.9"
              points={tempPoints}
            />

            {/* Battery SoC Curve */}
            <polyline
              fill="none"
              stroke="#0284C7"
              strokeWidth="2.2"
              points={socPoints}
            />

            {/* Active Scrubber Time Marker */}
            <line
              x1={cursorX}
              y1={padT}
              x2={cursorX}
              y2={padT + innerH}
              stroke="#0F172A"
              strokeWidth="1.2"
              strokeDasharray="3 2"
            />
          </svg>
        </div>
      </div>
    </section>
  );
};
