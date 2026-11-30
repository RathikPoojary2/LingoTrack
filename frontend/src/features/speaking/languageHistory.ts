/**
 * A short, general history of each language, shown on the speaking start step as background reading. It is written for LingoTrack
 * as a plain summary of well-known facts; it is not course content and is not stored in the database. A language without an entry
 * here simply shows no history section.
 */
export interface LanguageHistoryEntry {
  /** Three or four sentences. */
  summary: string
  /** A few key moments, oldest first. */
  moments: { when: string; what: string }[]
}

export const LANGUAGE_HISTORY: Record<string, LanguageHistoryEntry> = {
  en: {
    summary:
      'English began as the language of Anglo-Saxon settlers who came to Britain in the 5th century. After the Norman Conquest of 1066 it absorbed thousands of French and Latin words and became Middle English. Printing reached England in 1476 and helped fix spelling, and through the British Empire and later the United States English spread around the world.',
    moments: [
      { when: '5th century', what: 'Old English arrives in Britain with Anglo-Saxon settlers' },
      { when: '1066', what: 'The Norman Conquest brings a flood of French vocabulary' },
      { when: '1476', what: 'William Caxton sets up the first printing press in England' },
      { when: 'Today', what: 'Used as a first or second language by well over a billion people' },
    ],
  },
  hi: {
    summary:
      'Hindi is an Indo-Aryan language that grew out of Sanskrit through the Prakrit languages. Around Delhi, the Khari Boli dialect took in many Persian and Arabic words during the Delhi Sultanate and Mughal periods. Modern standard Hindi, written in the Devanagari script, took shape in the 19th and 20th centuries and became an official language of India.',
    moments: [
      { when: 'Ancient times', what: 'Sanskrit and the Prakrit languages lay the foundation' },
      { when: '13th to 18th century', what: 'Khari Boli develops around Delhi alongside Persian and Arabic influence' },
      { when: '1949 to 1950', what: 'Hindi in Devanagari is adopted as an official language of India' },
    ],
  },
  kn: {
    summary:
      'Kannada is a Dravidian language spoken mainly in Karnataka, and one of the oldest languages of India. Its earliest known inscription, the Halmidi inscription, dates from about 450 CE. The Kavirajamarga, from around 850 CE, is the earliest surviving work on poetry in Kannada, and in 2008 India recognised Kannada as a classical language.',
    moments: [
      { when: 'About 450 CE', what: 'The Halmidi inscription, the earliest known writing in Kannada' },
      { when: 'About 850 CE', what: 'The Kavirajamarga, the earliest surviving Kannada work on poetics' },
      { when: '12th century', what: 'Basavanna and others write the vachanas, simple spoken-style poems' },
      { when: '2008', what: 'Kannada is given classical language status' },
    ],
  },
  ta: {
    summary:
      "Tamil is a Dravidian language and one of the world's oldest living classical languages. Sangam literature, composed roughly between 300 BCE and 300 CE, is its early body of classical poetry, and Tamil-Brahmi inscriptions are among the earliest written records of southern India. In 2004 Tamil became the first language in India declared a classical language, and it is an official language in Sri Lanka and Singapore as well as being the language of Tamil Nadu.",
    moments: [
      { when: 'About 300 BCE to 300 CE', what: 'The Sangam period produces the first great Tamil poetry' },
      { when: 'Early centuries', what: 'Tamil-Brahmi inscriptions record the language in writing' },
      { when: '2004', what: 'Tamil is the first language in India declared a classical language' },
    ],
  },
  te: {
    summary:
      'Telugu is a Dravidian language spoken mainly in Andhra Pradesh and Telangana. Telugu words appear in inscriptions from the early centuries CE, and the first full Telugu inscription dates from the 6th century. In the 11th century Nannaya began translating the Mahabharata into Telugu, which marks the start of Telugu literature, and in 2008 Telugu was declared a classical language.',
    moments: [
      { when: 'Early centuries CE', what: 'Telugu words appear in inscriptions' },
      { when: '6th century', what: 'The first full inscription in Telugu is written' },
      { when: '11th century', what: "Nannaya's Mahabharata begins Telugu literature" },
      { when: '2008', what: 'Telugu is given classical language status' },
    ],
  },
  de: {
    summary:
      "German is a West Germanic language that developed from Old High German, first written down in the 8th century. Gutenberg's printing press, around 1450, and Martin Luther's Bible translation (the New Testament in 1522, the whole Bible in 1534) helped create a shared written German. A common spelling was agreed in 1901, and a spelling reform followed in 1996.",
    moments: [
      { when: '8th century', what: 'The first texts in Old High German are written down' },
      { when: 'About 1450', what: 'Gutenberg introduces printing with movable type in Mainz' },
      { when: '1522 to 1534', what: "Luther's Bible translation spreads a common written German" },
      { when: '1901 and 1996', what: 'A shared spelling is agreed, then reformed' },
    ],
  },
  es: {
    summary:
      'Spanish is a Romance language that grew from the Latin spoken in Iberia and was shaped by the Kingdom of Castile. It borrowed many words from Arabic during the centuries of Moorish rule in Spain. In 1492 Antonio de Nebrija published the first grammar of Spanish, the language spread across the Americas, and the Royal Spanish Academy, founded in 1713, still guides its standard form.',
    moments: [
      { when: 'Roman times onward', what: 'Latin spoken in Iberia slowly changes into early Spanish' },
      { when: 'Middle Ages', what: 'Castilian grows in influence and absorbs Arabic words' },
      { when: '1492', what: "Nebrija publishes the first grammar of Spanish; Spanish begins to cross the Atlantic" },
      { when: '1713', what: 'The Real Academia Española is founded' },
    ],
  },
  fr: {
    summary:
      'French is a Romance language that developed from the Latin spoken in Roman Gaul, with some influence from the Franks. The Oaths of Strasbourg of 842 are the oldest surviving text in an early form of French. In 1539 the Ordinance of Villers-Cotterêts made French the language of law and administration in France, the Académie française was founded in 1635, and French long served as the language of diplomacy.',
    moments: [
      { when: '842', what: 'The Oaths of Strasbourg, the oldest surviving text in early French' },
      { when: '1539', what: 'French becomes the language of law and administration in France' },
      { when: '1635', what: "The Académie française is founded to guard the language" },
    ],
  },
  it: {
    summary:
      "Italian is a Romance language that grew from the Latin spoken in Italy. Modern standard Italian is based on the Tuscan dialect of Florence, made famous by Dante's Divine Comedy in the early 14th century and by the writers Petrarch and Boccaccio. Italy was divided for centuries and most people spoke regional dialects, so Italian became a common spoken language only after unification in 1861, helped much later by schools and television.",
    moments: [
      { when: 'Early 14th century', what: "Dante writes the Divine Comedy in Tuscan" },
      { when: '14th century', what: 'Petrarch and Boccaccio make Tuscan the model for literature' },
      { when: '1861', what: 'Italy is unified and Italian slowly becomes everyday speech' },
    ],
  },
  ja: {
    summary:
      "Japanese belongs to the Japonic language family. It had no writing of its own until Chinese characters (kanji) arrived, and its oldest surviving written works, the Kojiki (712) and the Man'yōshū (8th century), come from the Nara period. In the Heian period the kana scripts, hiragana and katakana, were developed from kanji, and modern standard Japanese was shaped in the Meiji era after 1868 and by language reforms after 1945.",
    moments: [
      { when: '712', what: 'The Kojiki, one of the oldest surviving Japanese books, is completed' },
      { when: 'Heian period (794 to 1185)', what: 'Hiragana and katakana develop from kanji' },
      { when: 'After 1868', what: 'The Meiji era builds a national standard language' },
      { when: 'After 1945', what: 'Postwar reforms simplify the use of kanji' },
    ],
  },
}
