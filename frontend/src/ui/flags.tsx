import type { ReactNode } from 'react'

/**
 * Country flags drawn as SVG (emoji flags do not render on Windows) plus explicit language-to-country metadata.
 * A language is never "owned" by one country: each language lists its main country and other places where it is widely spoken.
 * The flag shown next to a language is decorative (aria-hidden); the language name is always printed beside it.
 */
export const COUNTRY_NAME: Record<string, string> = {
  GB: 'United Kingdom', US: 'United States', IN: 'India', DE: 'Germany', ES: 'Spain', FR: 'France', IT: 'Italy', JP: 'Japan',
  MX: 'Mexico', CA: 'Canada', AT: 'Austria', CH: 'Switzerland', AR: 'Argentina', BE: 'Belgium',
  SA: 'Saudi Arabia', KR: 'South Korea', CN: 'China', BR: 'Brazil', PT: 'Portugal', RU: 'Russia',
}

/** primary = the flag used where a single flag is needed; also = other major places where the language is spoken. */
export const LANGUAGE_GEO: Record<string, { primary: string; also: string[] }> = {
  en: { primary: 'GB', also: ['US', 'IN', 'CA'] },
  es: { primary: 'ES', also: ['MX', 'AR'] },
  fr: { primary: 'FR', also: ['CA', 'BE', 'CH'] },
  de: { primary: 'DE', also: ['AT', 'CH'] },
  it: { primary: 'IT', also: ['CH'] },
  ja: { primary: 'JP', also: [] },
  hi: { primary: 'IN', also: [] },
  kn: { primary: 'IN', also: [] },
  ta: { primary: 'IN', also: [] },
  te: { primary: 'IN', also: [] },
  ml: { primary: 'IN', also: [] },
  bn: { primary: 'IN', also: [] },
  mr: { primary: 'IN', also: [] },
  gu: { primary: 'IN', also: [] },
  pa: { primary: 'IN', also: [] },
  or: { primary: 'IN', also: [] },
  ur: { primary: 'IN', also: [] },
  as: { primary: 'IN', also: [] },
  sa: { primary: 'IN', also: [] },
  kok: { primary: 'IN', also: [] },
  ko: { primary: 'KR', also: [] },
  zh: { primary: 'CN', also: [] },
  pt: { primary: 'BR', also: ['PT'] },
  ar: { primary: 'SA', also: [] },
  ru: { primary: 'RU', also: [] },
}

const bands = (colors: string[], dir: 'v' | 'h', ratio?: number[]): ReactNode => {
  const total = ratio ? ratio.reduce((a, b) => a + b, 0) : colors.length
  let offset = 0
  return colors.map((c, i) => {
    const part = ((ratio ? ratio[i] : 1) / total) * (dir === 'v' ? 30 : 20)
    const el = dir === 'v' ? <rect key={i} x={offset} y={0} width={part + 0.2} height={20} fill={c} /> : <rect key={i} x={0} y={offset} width={30} height={part + 0.2} fill={c} />
    offset += part
    return el
  })
}

function art(code: string): ReactNode {
  switch (code) {
    case 'DE': return bands(['#000000', '#dd0000', '#ffce00'], 'h')
    case 'FR': return bands(['#0055a4', '#ffffff', '#ef4135'], 'v')
    case 'IT': return bands(['#009246', '#ffffff', '#ce2b37'], 'v')
    case 'BE': return bands(['#000000', '#fae042', '#ed2939'], 'v')
    case 'ES': return bands(['#aa151b', '#f1bf00', '#aa151b'], 'h', [1, 2, 1])
    case 'AT': return bands(['#ed2939', '#ffffff', '#ed2939'], 'h')
    case 'MX': return (<>{bands(['#006847', '#ffffff', '#ce1126'], 'v')}<circle cx="15" cy="10" r="2.4" fill="#8c6b3a" /></>)
    case 'CA': return (<>{bands(['#d52b1e', '#ffffff', '#d52b1e'], 'v', [1, 2, 1])}<path d="M15 4.5l1.3 3 2.7-1-1 3.2 2 .8-3.2 2.2.4 2.8h-4.4l.4-2.8-3.2-2.2 2-.8-1-3.2 2.7 1z" fill="#d52b1e" /></>)
    case 'JP': return (<><rect width="30" height="20" fill="#ffffff" /><circle cx="15" cy="10" r="5.5" fill="#bc002d" /></>)
    case 'CH': return (<><rect width="30" height="20" fill="#da291c" /><rect x="13" y="4" width="4" height="12" fill="#fff" /><rect x="9" y="8" width="12" height="4" fill="#fff" /></>)
    case 'RU': return bands(['#ffffff', '#0039a6', '#d52b1e'], 'h')
    case 'CN': return (<><rect width="30" height="20" fill="#de2910" /><path d="M6 3l1.2 3.4 3.6.1-2.9 2.2 1 3.5L6 10.1 3.1 12.2l1-3.5L1.2 6.5l3.6-.1z" fill="#ffde00" /></>)
    case 'BR': return (<><rect width="30" height="20" fill="#009c3b" /><path d="M15 2.5L27 10 15 17.5 3 10z" fill="#ffdf00" /><circle cx="15" cy="10" r="4.2" fill="#002776" /></>)
    case 'KR': return (<><rect width="30" height="20" fill="#ffffff" /><path d="M10.5 10a4.5 4.5 0 0 1 9 0z" fill="#cd2e3a" /><path d="M10.5 10a4.5 4.5 0 0 0 9 0z" fill="#0047a0" /><path d="M3 3l3 2M4 2l3 2M24 16l3 2M23 17l3 2" stroke="#000" strokeWidth="0.9" /></>)
    case 'PT': return (<><rect width="30" height="20" fill="#ff0000" /><rect width="12" height="20" fill="#006600" /><circle cx="12" cy="10" r="3.2" fill="#ffcc00" /></>)
    case 'SA': return (<><rect width="30" height="20" fill="#006c35" /><rect x="7" y="7" width="16" height="1.6" fill="#ffffff" /><rect x="8" y="13" width="14" height="1.2" fill="#ffffff" /></>)
    case 'AR': return (<>{bands(['#74acdf', '#ffffff', '#74acdf'], 'h')}<circle cx="15" cy="10" r="1.8" fill="#f6b40e" /></>)
    case 'IN':
      return (<>{bands(['#ff9933', '#ffffff', '#138808'], 'h')}<circle cx="15" cy="10" r="2.4" fill="none" stroke="#000080" strokeWidth="0.7" /><circle cx="15" cy="10" r="0.6" fill="#000080" /></>)
    case 'US':
      return (<>{Array.from({ length: 7 }, (_, i) => <rect key={i} x={0} y={i * (20 / 7)} width={30} height={20 / 7 + 0.1} fill={i % 2 ? '#ffffff' : '#b22234'} />)}<rect width="13" height="10.8" fill="#3c3b6e" />{[3, 6.5, 10].flatMap((x) => [2.5, 5.5, 8.5].map((y) => <circle key={`${x}${y}`} cx={x} cy={y} r="0.6" fill="#fff" />))}</>)
    case 'GB':
      return (<><rect width="30" height="20" fill="#012169" /><path d="M0 0L30 20M30 0L0 20" stroke="#fff" strokeWidth="4" /><path d="M0 0L30 20M30 0L0 20" stroke="#c8102e" strokeWidth="1.6" /><path d="M15 0V20M0 10H30" stroke="#fff" strokeWidth="6" /><path d="M15 0V20M0 10H30" stroke="#c8102e" strokeWidth="3.4" /></>)
    default: return <rect width="30" height="20" fill="#cbd5e1" />
  }
}

export function Flag({ country, height = 18 }: { country: string; height?: number }) {
  return (
    <svg className="flag" viewBox="0 0 30 20" width={(height * 3) / 2} height={height} aria-hidden focusable="false">
      <g>{art(country)}</g>
      <rect x="0.4" y="0.4" width="29.2" height="19.2" rx="2.5" fill="none" stroke="#29264f" strokeOpacity="0.55" strokeWidth="0.8" />
    </svg>
  )
}

/** Flag plus language name. `all` also shows the other countries where the language is spoken (small flags). */
export function LanguageTag({ code, name, all = false, height = 16 }: { code: string; name?: string; all?: boolean; height?: number }) {
  const geo = LANGUAGE_GEO[code]
  const countries = geo ? (all ? [geo.primary, ...geo.also] : [geo.primary]) : []
  const spoken = geo ? [geo.primary, ...geo.also].map((c) => COUNTRY_NAME[c] ?? c).join(', ') : ''
  return (
    <span className="lang-tag" title={spoken ? `${name ?? code} is spoken in: ${spoken}` : undefined}>
      <span className="lang-flags" aria-hidden>
        {countries.map((c) => <Flag key={c} country={c} height={height} />)}
      </span>
      <span>{name ?? code.toUpperCase()}</span>
    </span>
  )
}

/** Just the primary flag of a language (decorative; always place the language name next to it). */
export function LanguageFlag({ code, height = 18 }: { code: string; height?: number }) {
  const geo = LANGUAGE_GEO[code]
  return geo ? <Flag country={geo.primary} height={height} /> : null
}
