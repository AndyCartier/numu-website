import { FINISH_ORDER, representativeFinish } from '@/lib/tile-designer/arrangement'
import { COPY, fill } from '@/lib/tile-designer/copy'
import { STAGE_COPY as words } from '@/lib/tile-designer/copyRound2'
import { MAX_OVERRIDES } from '@/lib/tile-designer/share'
import type { FinishId, SizeSpec, WallCell, WallLayout, WallSpec } from '@/lib/tile-designer/types'
import { Chips, FeelSlider, FinishSwatch, WallMap } from '../controls'
import FinishPhotos from '../FinishPhotos'

export default function FinishControls({ wall, setWall, layout, dSize, finishes, crops, mixing, setMixing,
  changeCell, handFull, handUndo, undoHand, clearHand }: {
  wall: WallSpec
  setWall: (patch: Partial<WallSpec>) => void
  layout: WallLayout
  dSize: SizeSpec
  finishes: Record<string, FinishId>
  crops: Partial<Record<FinishId, string>>
  mixing: boolean
  setMixing: (open: boolean) => void
  changeCell: (cell: WallCell) => void
  handFull: boolean
  handUndo: number
  undoHand: () => void
  clearHand: () => void
}) {
  const handCount = Object.keys(wall.overrides).length
  return (
    <>
      <h2>{words.finishTitle}</h2>
      <p className="td-description">{COPY.finish.introMixed}</p>
      <FinishPhotos className="td-finish-photos" value={representativeFinish(wall)}
        onChange={finish => setWall({ finish, arrangement: 'single' })} />
      <div className="td-adjustments">
        <details open={mixing} onToggle={e => setMixing(e.currentTarget.open)}>
          <summary>{words.mix}</summary>
          <div className="td-adjust-body">
            <Chips name={COPY.finish.modeName} value={wall.arrangement} onChange={arrangement => setWall({ arrangement })}
              options={(['single', 'checker', 'scatter', 'drift'] as const).map(value => ({ value, label: COPY.finish.modes[value] }))} />
            {wall.arrangement === 'checker' && (
              <div className="td-pair">
                {[0, 1].map(i => (
                  <div key={i} role="group" aria-label={i === 0 ? COPY.finish.checkerA : COPY.finish.checkerB}>
                    {FINISH_ORDER.map(f => (
                      <FinishSwatch key={f} finish={f} on={wall.checker[i] === f} label={COPY.finish.names[f]} image={crops[f]}
                        onClick={() => setWall({ checker: (i === 0 ? [f, wall.checker[1]] : [wall.checker[0], f]) as [FinishId, FinishId] })} />
                    ))}
                  </div>
                ))}
              </div>
            )}
            {wall.arrangement === 'scatter' && (
              <>
                <p className="td-sub">{COPY.finish.mix}</p>
                {FINISH_ORDER.map(f => (
                  <FeelSlider key={f} label={COPY.finish.names[f]} left={COPY.shape.none} right={words.lots} value={Math.min(1, wall.mix[f] / 10)} onChange={v => setWall({ mix: { ...wall.mix, [f]: Math.round(v * 100) / 10 } })} />
                ))}
                <button type="button" className="td-ghost" onClick={() => setWall({ shuffleSeed: Math.floor(Math.random() * 1e9) })}>{COPY.finish.shuffle}</button>
              </>
            )}
            {wall.arrangement === 'drift' && (
              <Chips name={COPY.finish.driftName} value={wall.driftDirection} onChange={v => setWall({ driftDirection: v })}
                options={(['horizontal', 'vertical', 'diagonal'] as const).map(d => ({ value: d, label: COPY.finish.drift[d] }))} />
            )}
            {layout.cells.length > 0 && <p className="td-note">{COPY.finish.tap}</p>}
            {layout.cells.length > 0 && (
              <WallMap layout={layout} size={dSize} finishes={finishes} label={COPY.finish.map} hint={COPY.finish.mapHint}
                say={(c, f) => fill(COPY.finish.mapSay, { x: c.col + 1, y: c.row + 1, tone: COPY.finish.names[f] })}
                onChange={changeCell} />
            )}
            {handFull && <p className="td-note" role="status">{fill(COPY.finish.handFull, { n: MAX_OVERRIDES })}</p>}
            {(handCount > 0 || handUndo > 0) && (
              <div className="td-hand-actions">
                <button type="button" className="td-ghost" aria-disabled={handUndo === 0} onClick={() => { if (handUndo) undoHand() }}>{COPY.finish.undoHand}</button>
                {handCount > 0 && (
                  <button type="button" className="td-ghost" onClick={() => { clearHand(); document.querySelector<SVGSVGElement>('.td-wallmap svg')?.focus() }}>{fill(COPY.finish.clearHand, { n: handCount })}</button>
                )}
              </div>
            )}
          </div>
        </details>
      </div>
    </>
  )
}
