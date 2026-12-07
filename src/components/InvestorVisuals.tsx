'use client'

import { useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import Image from '@/components/SafariSafeImage'
import type { InvestorStory } from '@/lib/investorStory'

type Section = InvestorStory['sections'][number]
const products = [
  { name: 'FOLD', status: 'Physical prototype · performance testing ahead', src: '/images/catalogue/fold/fold-moss-hero.jpg', caption: 'Grown panel on moss. Photograph.' },
  { name: 'Mushroomiya', status: 'Large pendant · in development', src: '/images/mushroomiya/base39-lamp-01.jpg', caption: 'Lighting concept. Visualisation.' },
  { name: 'PALMYCO objects', status: 'Custom work · project-led production', src: '/images/user/palmyco-chair.jpg', caption: 'Chair prototype. Photograph.' },
]

function ProductGallery() {
  const [active, setActive] = useState(0)
  const product = products[active]
  return <div className="iv-gallery" data-investor-visual="products">
    <figure className="iv-product-photo"><div className="iv-product-frame"><Image key={product.src} src={product.src} alt={product.name} fill className="object-cover" sizes="(max-width: 800px) 100vw, 40vw" /></div><figcaption>{product.caption}</figcaption></figure>
    <div className="iv-product-selector"><p className="iv-caption">One material, different applications</p>{products.map((item, i) => <button key={item.name} type="button" aria-pressed={i === active} onClick={() => setActive(i)}><span className="font-display">{item.name}</span><small>{item.status}</small><span aria-hidden="true">{i === active ? '↗' : '+'}</span></button>)}</div>
  </div>
}

function MaterialFlow() {
  const reduced = useReducedMotion()
  return <figure className="iv-material" data-investor-visual="material-flow">
    <div className="iv-material-images"><Image src="/images/catalogue/material/palmyco-samples-in-hand.jpg" alt="Grown PALMYCO samples held in hand" fill sizes="(max-width: 800px) 100vw, 50vw" className="object-cover" /></div>
    <div className="iv-flow"><div className="iv-flow-inputs"><span>Palm fibre</span><span aria-hidden="true">+</span><span>Mycelium</span></div><motion.div className="iv-flow-line" initial={false} whileInView={reduced ? undefined : { scaleY: [0.4, 1] }} viewport={{ once: true }} aria-hidden="true" /><strong className="font-display">PALMYCO</strong><p>Grow → dry → finish → quality control</p><div className="iv-flow-outputs"><span>Surfaces</span><span>Lighting</span><span>Objects</span></div></div>
    <figcaption>Shared material platform. Product suitability and performance are assessed separately.</figcaption>
  </figure>
}

function Roadmap({ section }: { section: Section }) {
  const [active, setActive] = useState(0)
  const cards = section.cards || []
  if (!cards.length) return null
  return <div className="iv-roadmap" data-investor-visual="roadmap"><div className="iv-roadmap-track" aria-label="Operating plan stages">{cards.map((card, i) => <button type="button" key={card.title} aria-pressed={i === active} onClick={() => setActive(i)}><span className="iv-stage-number">0{i + 1}</span><span>{card.title}</span><span className="iv-stage-line" aria-hidden="true" /></button>)}</div><div className="iv-roadmap-scene"><figure><Image src={['/images/founder/founder_in_action.jpg', '/images/catalogue/fold/fold-drying-rack.jpg', '/images/user/fold-panel-studio.jpg'][active % 3]} alt={cards[active].title} fill className="object-cover" sizes="(max-width: 800px) 100vw, 60vw" /></figure><div aria-live="polite"><p className="iv-caption">Operating plan · stage {active + 1}</p><h3 className="font-display">{cards[active].title}</h3><p>{cards[active].body}</p></div></div></div>
}

function CapitalMap({ section, amount }: { section: Section; amount: string }) {
  const reduced = useReducedMotion()
  const [active, setActive] = useState(0)
  const cards = section.cards || []
  if (!cards.length) return null
  return <div className="iv-capital" data-investor-visual="capital-map"><svg className="iv-capital-connectors" viewBox="0 0 48 420" preserveAspectRatio="none" aria-hidden="true">{cards.map((card, i) => <motion.path key={card.title} d={`M 0 210 H 24 V ${35 + i * 70} H 48`} fill="none" stroke={i === active ? '#d3bc98' : '#ffffff35'} strokeWidth={i === active ? 2 : 1} initial={false} animate={{ pathLength: i === active ? 1 : .95 }} transition={{ duration: reduced ? 0 : .4 }} />)}</svg><div className="iv-capital-source"><span className="iv-caption">Proposed seed</span><strong className="font-display">{amount}</strong><span>Small factory → tested products → repeat orders</span></div><div className="iv-capital-branches">{cards.map((card, i) => <button type="button" key={card.title} aria-pressed={active === i} onClick={() => setActive(i)}><span aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>{card.title}<span aria-hidden="true">↗</span></button>)}</div><div className="iv-capital-detail" aria-live="polite"><h3 className="font-display">{cards[active].title}</h3><p>{cards[active].body}</p><small>Funding priorities, not percentage allocations.</small></div></div>
}

function EngineMap({ section }: { section: Section }) {
  return <ol className="iv-engines" data-investor-visual="engines">{section.cards?.map((card, i) => <li key={card.title}><span className="iv-engine-index">0{i + 1}</span><h3 className="font-display">{card.title}</h3><p>{card.body}</p><span className="iv-engine-stage">{['Initial commercial route', 'Evidence before specification', 'Research and validation'][i] || 'Development'}</span></li>)}</ol>
}


function EconomicsFlow() {
  return <figure className="iv-economics" data-investor-visual="economics"><div><span>Realised selling price</span><strong className="font-display">Revenue per unit</strong></div><span className="iv-equation" aria-hidden="true">−</span><div><span>Materials · rejects · finishing · delivery</span><strong className="font-display">Variable cost</strong></div><span className="iv-equation" aria-hidden="true">=</span><div className="iv-contribution"><span>Before fixed costs</span><strong className="font-display">Contribution</strong></div><figcaption>Contribution × units sold must cover fixed operating costs. This is an economics framework, not a forecast.</figcaption></figure>
}

export const VISUAL_SECTIONS = ['opportunity', 'material', 'traction', 'market', 'roadmap', 'financials', 'team', 'ask']
export default function InvestorVisuals({ section, story }: { section: Section; story: InvestorStory }) {
  if (section.id === 'opportunity') return <figure className="iv-waste" data-investor-visual="opportunity"><Image src="/images/talk/woodshow/waste-pile-palm-agricultural.jpg" alt="Dry date-palm agricultural residue" fill className="object-cover" sizes="100vw" /><figcaption><span>Regional feedstock</span><strong className="font-display">A new life<br />for palm residue.</strong><small>Feedstock image. Not a measure of NUMU’s supply or waste diverted.</small></figcaption></figure>
  if (section.id === 'material') return <MaterialFlow />
  if (section.id === 'traction') return <ProductGallery />
  if (section.id === 'market') return <EngineMap section={section} />
  if (section.id === 'roadmap') return <Roadmap section={section} />
  if (section.id === 'financials') return <EconomicsFlow />
  if (section.id === 'team') return <figure className="iv-founder" data-investor-visual="founder"><Image src="/images/founder/founder_in_action.jpg" alt="Andy working with grown material in the Dubai lab" fill className="object-cover" sizes="100vw" /><figcaption>Founder-led material development and production in Dubai.</figcaption></figure>
  if (section.id === 'ask') return <CapitalMap section={section} amount={story.hero.stats[0]?.value || 'Seed capital'} />
  return null
}
