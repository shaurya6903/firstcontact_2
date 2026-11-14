import { useEffect, useMemo, useState } from 'react';
import { ComparisonWorkspace } from './components/ComparisonWorkspace';
import { DispersionGrid500m } from './components/DispersionGrid500m';
import { HardwareProfileSelector } from './components/HardwareProfileSelector';
import { HeaderAdamBridge } from './components/HeaderAdamBridge';
import { HorizonPanorama2D } from './components/HorizonPanorama2D';
import { LaunchSlipMatrix } from './components/LaunchSlipMatrix';
import { ThreeTerrainViewer } from './components/ThreeTerrainViewer';
import { getSiteById, getSpacecraftById } from './science/lunarData';
import {
  buildAnalysisCsv,
  computeParetoSiteRankings,
  runSiteAnalysis,
} from './science/physicsEngine';
import type {
  PersonaMode,
  SolverConstraints,
  SpacecraftProfile,
  WeightConfig,
} from './science/types';

const NOMINAL_CELL_INDEX = 12; // (dx=0, dy=0)
const IM2_CRATER_TRAP_CELL_INDEX = 20; // row=4 (+200m N), col=0 (-200m E)

export default function App() {
  const [siteId, setSiteId] = useState<string>('PGDA-20');
  const [spacecraftId, setSpacecraftId] =
    useState<SpacecraftProfile['id']>('nova-c');
  const [selectedCellIndex, setSelectedCellIndex] =
    useState<number>(NOMINAL_CELL_INDEX);
  const [persona, setPersona] = useState<PersonaMode>('planner');
  const [activeHourIndex, setActiveHourIndex] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  const [constraints, setConstraints] = useState<SolverConstraints>({
    maxDarknessHrs: 24,
    minCommsWindowHrs: 6,
    mastHeightM: 3.0,
    missionDurationDays: 14,
    epochOffsetDays: 0,
  });

  const [weights, setWeights] = useState<WeightConfig>({
    sun: 0.45,
    earth: 0.35,
    terrain: 0.2,
  });

  const activeSite = useMemo(() => getSiteById(siteId), [siteId]);
  const activeSpacecraft = useMemo(
    () => getSpacecraftById(spacecraftId),
    [spacecraftId]
  );

  const analysis = useMemo(
    () =>
      runSiteAnalysis(
        activeSite,
        activeSpacecraft,
        constraints,
        selectedCellIndex,
        weights
      ),
    [activeSite, activeSpacecraft, constraints, selectedCellIndex, weights]
  );

  const paretoRankings = useMemo(
    () => computeParetoSiteRankings(activeSpacecraft, constraints, weights),
    [activeSpacecraft, constraints, weights]
  );

  const clampedHour = Math.min(
    activeHourIndex,
    Math.max(0, analysis.timeSeries.length - 1)
  );
  const currentPoint = analysis.timeSeries[clampedHour] ?? analysis.timeSeries[0];

  const isReplayActive =
    siteId === 'PGDA-20' &&
    spacecraftId === 'nova-c' &&
    selectedCellIndex === IM2_CRATER_TRAP_CELL_INDEX;

  // Timeline playback loop (advances 2 hours every 150ms when playing)
  useEffect(() => {
    if (!isPlaying) return;
    const maxHour = Math.max(1, analysis.timeSeries.length - 1);
    const id = window.setInterval(() => {
      setActiveHourIndex((prev) => (prev + 2 > maxHour ? 0 : prev + 2));
    }, 150);
    return () => window.clearInterval(id);
  }, [isPlaying, analysis.timeSeries.length]);

  const handleSiteChange = (nextSiteId: string) => {
    setSiteId(nextSiteId);
    setSelectedCellIndex(NOMINAL_CELL_INDEX);
    setActiveHourIndex(0);
    setIsPlaying(false);
  };

  const handleSelectSpacecraft = (id: SpacecraftProfile['id']) => {
    const profile = getSpacecraftById(id);
    setSpacecraftId(id);
    setConstraints((prev) => ({
      ...prev,
      mastHeightM: profile.defaultMastM,
    }));
  };

  const handleUpdateConstraints = (patch: Partial<SolverConstraints>) => {
    setConstraints((prev) => ({ ...prev, ...patch }));
  };

  const handleToggleIm2Replay = () => {
    setSiteId('PGDA-20');
    setSpacecraftId('nova-c');
    setSelectedCellIndex(IM2_CRATER_TRAP_CELL_INDEX);
    setConstraints((prev) => ({
      ...prev,
      mastHeightM: 3.0,
      epochOffsetDays: 0,
      missionDurationDays: 14,
    }));
    setActiveHourIndex(12);
    setIsPlaying(false);
  };

  const handleResetNominal = () => {
    setSiteId('PGDA-20');
    setSpacecraftId('nova-c');
    setSelectedCellIndex(NOMINAL_CELL_INDEX);
    setConstraints((prev) => ({
      ...prev,
      mastHeightM: 3.0,
      epochOffsetDays: 0,
    }));
    setActiveHourIndex(0);
    setIsPlaying(false);
  };

  const handleExportCsv = () => {
    const csv = buildAnalysisCsv(analysis);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `first-contact-${analysis.site.siteId.toLowerCase()}-dx${analysis.selectedCell.dxM}-dy${analysis.selectedCell.dyM}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  };

  const { summary, selectedCell } = analysis;

  return (
    <div
      id="top"
      data-state={summary.status}
      data-persona={persona}
      className="min-h-screen bg-[#F3F6FA] text-[#0F172A] flex flex-col"
    >
      <HeaderAdamBridge
        analysis={analysis}
        activeHourIndex={clampedHour}
        currentPoint={currentPoint}
        persona={persona}
        isPlaying={isPlaying}
        isReplayActive={isReplayActive}
        onPersonaChange={setPersona}
        onSiteChange={handleSiteChange}
        onHourChange={(h) => {
          setIsPlaying(false);
          setActiveHourIndex(h);
        }}
        onTogglePlay={() => setIsPlaying((p) => !p)}
        onToggleIm2Replay={handleToggleIm2Replay}
        onResetNominal={handleResetNominal}
      />

      <main className="max-w-[1440px] w-full mx-auto px-4 lg:px-6 py-6 flex flex-col gap-6">
        {/* Primary KPI Telemetry Strip */}
        <section
          aria-label="Key Mission Survival Metrics"
          className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5"
        >
          <div className="bg-white border border-[#DCE5F2] rounded-xl p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] flex flex-col justify-between">
            <div>
              <div className="text-xs font-medium text-[#475569] mb-1">Solar Persistence</div>
              <div className="text-2xl font-mono font-bold tabular-nums text-[#D97706] tracking-tight">
                {summary.pSunPct.toFixed(1)}
                <span className="text-xs font-medium text-[#64748B] ml-1">%</span>
              </div>
            </div>
            <div className="mt-2.5">
              <div className="h-1.5 w-full bg-[#FEF3C7] rounded-full overflow-hidden mb-1.5">
                <div
                  className="h-full bg-[#D97706] rounded-full transition-all duration-300"
                  style={{ width: `${Math.max(2, Math.min(100, summary.pSunPct))}%` }}
                />
              </div>
              <div className="text-[11px] font-mono text-[#64748B]">
                Max dark {summary.longestDarknessHrs}h
              </div>
            </div>
          </div>

          <div className="bg-white border border-[#DCE5F2] rounded-xl p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] flex flex-col justify-between">
            <div>
              <div className="text-xs font-medium text-[#475569] mb-1">Earth DTE Link</div>
              <div className="text-2xl font-mono font-bold tabular-nums text-[#0284C7] tracking-tight">
                {summary.pEarthPct.toFixed(1)}
                <span className="text-xs font-medium text-[#64748B] ml-1">%</span>
              </div>
            </div>
            <div className="mt-2.5">
              <div className="h-1.5 w-full bg-[#E0F2FE] rounded-full overflow-hidden mb-1.5">
                <div
                  className="h-full bg-[#0284C7] rounded-full transition-all duration-300"
                  style={{ width: `${Math.max(2, Math.min(100, summary.pEarthPct))}%` }}
                />
              </div>
              <div className="text-[11px] font-mono text-[#64748B]">
                Max gap {summary.longestCommsGapHrs}h
              </div>
            </div>
          </div>

          <div className="bg-white border border-[#DCE5F2] rounded-xl p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] flex flex-col justify-between">
            <div>
              <div className="text-xs font-medium text-[#475569] mb-1">Simultaneous Sun+DTE</div>
              <div className="text-2xl font-mono font-bold tabular-nums text-[#4F46E5] tracking-tight">
                {summary.pSimultaneousPct.toFixed(1)}
                <span className="text-xs font-medium text-[#64748B] ml-1">%</span>
              </div>
            </div>
            <div className="mt-2.5">
              <div className="h-1.5 w-full bg-[#E0E7FF] rounded-full overflow-hidden mb-1.5">
                <div
                  className="h-full bg-[#4F46E5] rounded-full transition-all duration-300"
                  style={{ width: `${Math.max(2, Math.min(100, summary.pSimultaneousPct))}%` }}
                />
              </div>
              <div className="text-[11px] font-mono text-[#64748B]">
                Active ops window
              </div>
            </div>
          </div>

          <div className="bg-white border border-[#DCE5F2] rounded-xl p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] flex flex-col justify-between">
            <div>
              <div className="text-xs font-medium text-[#475569] mb-1">Min Battery SoC</div>
              <div
                className={`text-2xl font-mono font-bold tabular-nums tracking-tight ${
                  summary.hoursToDepletion !== null
                    ? 'text-[#E11D48]'
                    : summary.minBatterySocPct < 35
                      ? 'text-[#D97706]'
                      : 'text-[#059669]'
                }`}
              >
                {summary.minBatterySocPct.toFixed(1)}
                <span className="text-xs font-medium text-[#64748B] ml-1">%</span>
              </div>
            </div>
            <div className="mt-2.5">
              <div
                className={`h-1.5 w-full rounded-full overflow-hidden mb-1.5 ${
                  summary.hoursToDepletion !== null
                    ? 'bg-[#FFE4E6]'
                    : summary.minBatterySocPct < 35
                      ? 'bg-[#FEF3C7]'
                      : 'bg-[#D1FAE5]'
                }`}
              >
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    summary.hoursToDepletion !== null
                      ? 'bg-[#E11D48]'
                      : summary.minBatterySocPct < 35
                        ? 'bg-[#D97706]'
                        : 'bg-[#059669]'
                  }`}
                  style={{ width: `${Math.max(2, Math.min(100, summary.minBatterySocPct))}%` }}
                />
              </div>
              <div className="text-[11px] font-mono text-[#64748B]">
                {summary.hoursToDepletion !== null
                  ? `Depleted at T+${summary.hoursToDepletion}h`
                  : 'Survives window'}
              </div>
            </div>
          </div>

          <div className="bg-white border border-[#DCE5F2] rounded-xl p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] flex flex-col justify-between">
            <div>
              <div className="text-xs font-medium text-[#475569] mb-1">Local Footpad Slope</div>
              <div
                className={`text-2xl font-mono font-bold tabular-nums tracking-tight ${
                  summary.slopeWithinLimit ? 'text-[#0F172A]' : 'text-[#E11D48]'
                }`}
              >
                {selectedCell.slopeDeg.toFixed(1)}
                <span className="text-xs font-medium text-[#64748B] ml-1">deg</span>
              </div>
            </div>
            <div className="mt-2.5">
              <div className="h-1.5 w-full bg-[#E2E8F0] rounded-full overflow-hidden mb-1.5">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    summary.slopeWithinLimit ? 'bg-[#0F172A]' : 'bg-[#E11D48]'
                  }`}
                  style={{
                    width: `${Math.min(100, (selectedCell.slopeDeg / Math.max(1, activeSpacecraft.maxSlopeDeg * 1.5)) * 100)}%`,
                  }}
                />
              </div>
              <div className="text-[11px] font-mono text-[#64748B]">
                Limit ≤{activeSpacecraft.maxSlopeDeg.toFixed(0)}° ({activeSpacecraft.name})
              </div>
            </div>
          </div>

          <div className="bg-white border border-[#DCE5F2] rounded-xl p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] flex flex-col justify-between">
            <div>
              <div className="text-xs font-medium text-[#475569] mb-1">Diviner Temp Range</div>
              <div className="text-2xl font-mono font-bold tabular-nums text-[#0F172A] tracking-tight">
                {summary.minSurfaceTempK.toFixed(0)}–{summary.maxSurfaceTempK.toFixed(0)}
                <span className="text-xs font-medium text-[#64748B] ml-1">K</span>
              </div>
            </div>
            <div className="mt-2.5">
              <div className="h-1.5 w-full bg-[#E2E8F0] rounded-full overflow-hidden mb-1.5">
                <div
                  className="h-full bg-[#0284C7] rounded-full transition-all duration-300"
                  style={{ width: `${Math.max(4, Math.min(100, summary.weightedSuitabilityScore))}%` }}
                />
              </div>
              <div className="text-[11px] font-mono text-[#64748B]">
                Suitability {summary.weightedSuitabilityScore.toFixed(1)}
              </div>
            </div>
          </div>
        </section>

        {/* Top Dual Viewport: 3D Grazing Terrain + 2D 360° Horizon Panorama */}
        <section
          id="terrain-horizon"
          className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch"
        >
          <ThreeTerrainViewer
            site={activeSite}
            dispersionGrid={analysis.dispersionGrid}
            selectedCellIndex={selectedCellIndex}
            mastHeightM={constraints.mastHeightM}
            currentPoint={currentPoint}
            onSelectCell={setSelectedCellIndex}
          />
          <HorizonPanorama2D
            site={activeSite}
            adjustedHorizonDeg={analysis.adjustedHorizonDeg}
            timeSeries={analysis.timeSeries}
            currentPoint={currentPoint}
            persona={persona}
            mastHeightM={constraints.mastHeightM}
          />
        </section>

        {/* Spacecraft Hardware & Mast Controls */}
        <HardwareProfileSelector
          selectedSpacecraftId={spacecraftId}
          constraints={constraints}
          onSelectSpacecraft={handleSelectSpacecraft}
          onUpdateConstraints={handleUpdateConstraints}
        />

        {/* Center/Bottom Dual Analysis: 5x5 Dispersion Grid + 30-Day Launch Slip Matrix */}
        <section
          id="dispersion-slip"
          className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch"
        >
          <div className="lg:col-span-5 flex flex-col">
            <DispersionGrid500m
              cells={analysis.dispersionGrid}
              selectedCellIndex={selectedCellIndex}
              spacecraft={activeSpacecraft}
              onSelectCell={setSelectedCellIndex}
            />
          </div>
          <div className="lg:col-span-7 flex flex-col">
            <LaunchSlipMatrix
              launchSlip30d={analysis.launchSlip30d}
              timeSeries={analysis.timeSeries}
              activeHourIndex={clampedHour}
              constraints={constraints}
              onSelectEpochSlip={(slip) =>
                handleUpdateConstraints({ epochOffsetDays: slip })
              }
              onSelectHour={(h) => {
                setIsPlaying(false);
                setActiveHourIndex(h);
              }}
            />
          </div>
        </section>

        {/* Multi-Site Pareto Solver & Provenance */}
        <ComparisonWorkspace
          rankings={paretoRankings}
          activeSiteId={siteId}
          weights={weights}
          analysis={analysis}
          onSelectSite={handleSiteChange}
          onUpdateWeights={setWeights}
          onExportCsv={handleExportCsv}
        />
      </main>
    </div>
  );
}
