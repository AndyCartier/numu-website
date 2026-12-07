export type InvestorFinancialModel = {
  asOf: string
  currency: string
  periods: string[]
  openingAfterFunding: number
  cases: Record<string, { revenue: number[]; cash: number[]; operatingResult: number[]; totalRevenue: number; grossMargin: number; endingCash: number; totalOperatingResult: number }>
  sources: { label: string; value: number }[]
  uses: { label: string; value: number }[]
}

export type InvestorStory = {
  financialModel?: InvestorFinancialModel
  hero: {
    sublabel: string
    lines: string[]
    meta: string
    stats: { value: string; label: string }[]
  }
  sections: {
    id: string
    label: string
    heading: string
    intro?: string
    cards?: { title: string; body: string }[]
    stats?: { value: number; prefix?: string; suffix?: string; decimals?: number; label: string }[]
    projection?: { year: string; revenue: number; ebitda: string }[]
    note?: string
  }[]
}
