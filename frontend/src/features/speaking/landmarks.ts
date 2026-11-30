/**
 * Local cartoon-style vector landmark illustrations for the 25 catalogue languages,
 * stored in `public/speaking/landmarks/<code>.svg` (no hotlinking, no external dependencies).
 */
export interface LandmarkCredit {
  place: string
  author: string
  license: string
  licenseUrl: string
  source: string
}

const credit = (place: string): LandmarkCredit => ({
  place,
  author: 'LingoTrack',
  license: 'CC0',
  licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
  source: '',
})

export const LANDMARKS: Record<string, LandmarkCredit> = {
  en: credit('Big Ben, London'),
  hi: credit('India Gate, New Delhi'),
  ta: credit('Brihadeeswarar Temple'),
  te: credit('Charminar, Hyderabad'),
  kn: credit('Mysore Palace'),
  ml: credit('Kerala backwaters and traditional houseboat'),
  de: credit('Brandenburg Gate, Berlin'),
  es: credit('Sagrada Familia, Barcelona'),
  fr: credit('Eiffel Tower, Paris'),
  it: credit('Colosseum, Rome'),
  ja: credit('Mount Fuji and traditional pagoda'),
  bn: credit('Howrah Bridge, Kolkata'),
  mr: credit('Gateway of India, Mumbai'),
  gu: credit('Statue of Unity, Gujarat'),
  pa: credit('Golden Temple, Amritsar'),
  or: credit('Konark Sun Temple, Odisha'),
  ur: credit('Traditional Mughal architecture'),
  as: credit('Kaziranga landscape and traditional Assamese architecture'),
  sa: credit('Ancient Indian Gurukul'),
  kok: credit('Goa coastline and Portuguese-influenced architecture'),
  ko: credit('Gyeongbokgung Palace, Seoul'),
  zh: credit('Great Wall of China'),
  pt: credit('Belém Tower, Lisbon'),
  ar: credit('Traditional Arabian architecture and desert landscape'),
  ru: credit("Saint Basil's Cathedral, Moscow"),
}

export const landmarkSrc = (code: string): string | null => (code in LANDMARKS ? `/speaking/landmarks/${code}.svg` : null)
