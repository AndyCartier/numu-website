'use client'

import { useEffect, useRef, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import type { InvestorFinancialModel } from '@/lib/investorStory'

const amount = (value: number) => `${value < 0 ? '−' : ''}AED ${Math.abs(value) >= 1e6 ? `${(Math.abs(value) / 1e6).toFixed(2)}M` : `${(Math.abs(value) / 1000).toFixed(0)}K`}`
const exact = (value: number) => new Intl.NumberFormat('en-AE', { style: 'currency', currency: 'AED', maximumFractionDigits: 0 }).format(value)
const metricNames = { cash: 'Closing cash', revenue: 'Quarterly revenue', operatingResult: 'Operating result' }
type Metric = keyof typeof metricNames

export default function InvestorFinancials({ model }: { model: InvestorFinancialModel }) {
  const [scenario, setScenario] = useState(Object.keys(model.cases)[0])
  const [metric, setMetric] = useState<Metric>('cash')
  const [period, setPeriod] = useState(model.periods.length - 1)
  const reduced = useReducedMotion()
  const svgRef = useRef<SVGSVGElement>(null)
  const [plotWidth, setPlotWidth] = useState(800)
  useEffect(() => {
    if (!svgRef.current || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(entries => { if (entries[0]?.contentRect.width > 0) setPlotWidth(entries[0].contentRect.width) })
    observer.observe(svgRef.current)
    return () => observer.disconnect()
  }, [metric])
  const selected = model.cases[scenario]
  const values = metric === 'cash' ? [model.openingAfterFunding, ...selected.cash] : selected[metric]
  const labels = metric === 'cash' ? ['M0', ...model.periods] : model.periods
  const scale = Math.max(...Object.values(model.cases).flatMap(item => metric === 'cash' ? [model.openingAfterFunding, ...item.cash] : item[metric].map(Math.abs)), 1)
  const points = values.map((value, i) => [24 + i * Math.max(1, plotWidth - 48) / Math.max(1, values.length - 1), 245 - value / scale * 220])
  const path = points.map(([x,y], i) => `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`).join(' ')
  return <div className="iv-finance" data-investor-visual="financial-charts">
    <div className="iv-model-heading"><p>18-month working model · {model.asOf} · projections · AED</p><div className="iv-toggle" aria-label="Financial scenario">{Object.keys(model.cases).map(name => <button key={name} type="button" aria-pressed={scenario === name} onClick={() => setScenario(name)}>{name}</button>)}</div></div>
    <div className="iv-model-stats" aria-live="polite">{[[amount(selected.totalRevenue),'18-month revenue'],[`${(selected.grossMargin * 100).toFixed(1)}%`,'Gross margin'],[amount(selected.endingCash),'Cash at month 18'],[amount(selected.totalOperatingResult),'18-month operating result']].map(([value,label]) => <div key={label}><strong className="font-display">{value}</strong><span>{label}</span></div>)}</div>
    <div className="iv-toggle iv-metrics" aria-label="Financial chart">{(Object.keys(metricNames) as Metric[]).map(key => <button key={key} type="button" aria-pressed={metric === key} onClick={() => setMetric(key)}>{metricNames[key]}</button>)}</div>
    <figure className="iv-model-chart" aria-label={`${scenario} projected ${metricNames[metric]}`}>
      <div className="iv-chart-range"><span>{metric === 'operatingResult' ? '0' : amount(scale)}</span><span>{metric === 'operatingResult' ? amount(-scale) : '0'}</span></div>
      {metric === 'cash' ? <svg ref={svgRef} viewBox={`0 0 ${plotWidth} 270`} role="img" aria-label={`${scenario} projected closing cash over 18 months`}><title>Projected cash, {scenario}</title>{[25,135,245].map(y => <line key={y} x1="24" x2={plotWidth - 24} y1={y} y2={y} stroke="#ffffff25" />)}<motion.path initial={false} animate={{ d: path }} fill="none" stroke="#d3bc98" strokeWidth="3" vectorEffect="non-scaling-stroke" transition={{ duration: reduced ? 0 : .45 }} />{points.map(([x,y],i) => <circle key={i} cx={x} cy={y} r={i === period + 1 ? 7 : 4} fill={i === period + 1 ? '#f5f1e8' : '#d3bc98'} />)}</svg> : <div className={`iv-model-bars${metric === 'operatingResult' ? ' iv-model-bars-negative' : ''}`}>{values.map((value,i) => <div key={i}><motion.span initial={false} animate={{ height: `${Math.abs(value)/scale*100}%` }} transition={{ duration: reduced ? 0 : .4 }} style={{ backgroundColor: i === period ? '#d3bc98' : '#8c7c67' }} /></div>)}</div>}
      <div className={`iv-chart-axis${metric === 'cash' ? ' iv-chart-axis-cash' : ''}`} style={{ gridTemplateColumns: `repeat(${labels.length},minmax(0,1fr))` }}>{labels.map((label,i) => <span key={label} style={metric === 'cash' ? { left: `calc(24px + (100% - 48px) * ${i / Math.max(1,labels.length-1)})` } : undefined}>{label}</span>)}</div>
      <figcaption>{metric === 'cash' ? 'Cash includes the proposed SAFE and modelled customer receipts. The first point is opening cash plus funding.' : metric === 'revenue' ? 'Projected revenue by three-month period. The SAFE is financing and is excluded from revenue.' : 'Projected operating result after depreciation. Negative bars represent operating losses.'}</figcaption>
    </figure>
    <div className="iv-period-selector" aria-label="Inspect a model period">{model.periods.map((label,i) => <button key={label} type="button" aria-pressed={period === i} onClick={() => setPeriod(i)}>{label}<small>M{i*3+1}–{(i+1)*3}</small></button>)}</div>
    <p className="iv-period-value" aria-live="polite">{scenario} · {model.periods[period]} · {metricNames[metric]} <strong>{exact(selected[metric][period])}</strong></p>
    <details className="iv-evidence"><summary>View model data</summary><div className="iv-data-scroll"><table><caption>{scenario} projections · AED · {model.asOf}</caption><thead><tr><th>Period</th><th>Revenue</th><th>Closing cash</th><th>Operating result</th></tr></thead><tbody>{model.periods.map((label,i) => <tr key={label}><th>{label}</th><td>{exact(selected.revenue[i])}</td><td>{exact(selected.cash[i])}</td><td>{exact(selected.operatingResult[i])}</td></tr>)}</tbody></table></div></details>
  </div>
}

export function InvestorFundingChart({ model }: { model: InvestorFinancialModel }) {
  const total = model.sources.reduce((sum,item)=>sum+item.value,0)
  return <figure className="iv-funding" data-investor-visual="funding-chart"><h3 className="font-display">How the 18-month plan is funded.</h3><p>Base-case sources and uses · AED · includes projected customer receipts</p>{[{label:'Sources',items:model.sources},{label:'Uses, including closing reserve',items:model.uses}].map(group=><div key={group.label} className="iv-funding-group"><h4>{group.label} <span>{amount(total)}</span></h4><div className="iv-funding-strip" aria-hidden="true">{group.items.map((item,i)=><span key={item.label} style={{width:`${100*item.value/total}%`,backgroundColor:['#d3bc98','#ab9175','#847360','#695e50','#c4b7a5','#9e9689','#655b52','#e7e1d6'][i%8]}} />)}</div><ul>{group.items.map((item,i)=><li key={item.label}><span aria-hidden="true" style={{backgroundColor:['#d3bc98','#ab9175','#847360','#695e50','#c4b7a5','#9e9689','#655b52','#e7e1d6'][i%8]}} /><span>{item.label}</span><strong>{exact(item.value)}</strong></li>)}</ul></div>)}<figcaption>Sources equal uses in the workbook. This is the whole cash plan, including customer receipts and closing reserve; it is not a percentage allocation of the SAFE alone.</figcaption></figure>
}
