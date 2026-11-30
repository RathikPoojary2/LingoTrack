/**
 * Small real images for the "key moments" of the language histories (manuscripts, monuments, portraits, places). They are openly
 * licensed files from Wikimedia Commons (CC0, public domain, CC BY, CC BY-SA), resized to thumbnails and stored in
 * `public/speaking/history/<language>-<moment number>.jpg` (no hotlinking). Credits are shown next to the history because several
 * licences require attribution. A moment without an entry here simply shows no image.
 */
export interface HistoryImageCredit {
  title: string
  author: string
  license: string
  licenseUrl: string
  source: string
}

export const HISTORY_IMAGES: Record<string, HistoryImageCredit> = {
  "de-1": { title: "Hildebrandslied Facsimile 1830", author: "Wilhelm Grimm", license: "Public domain", licenseUrl: "", source: "https://commons.wikimedia.org/wiki/File:Hildebrandslied_Facsimile_1830.jpg" },
  "de-2": { title: "Gutenberg Bible, New York Public Library, USA. Pic 01", author: "Joshua Keller", license: "CC BY 2.0", licenseUrl: "https://creativecommons.org/licenses/by/2.0", source: "https://commons.wikimedia.org/wiki/File:Gutenberg_Bible,_New_York_Public_Library,_USA._Pic_01.jpg" },
  "de-3": { title: "Title page of Luther's first edition of the entire Bible Wittenberg, 1534", author: "Author Johann Michael Reu", license: "Public domain", licenseUrl: "", source: "https://commons.wikimedia.org/wiki/File:Title_page_of_Luther%27s_first_edition_of_the_entire_Bible_Wittenberg,_1534.png" },
  "de-4": { title: "DUDEN B 1903 0101 PAF1", author: "Konrad Duden", license: "Public domain", licenseUrl: "", source: "https://commons.wikimedia.org/wiki/File:DUDEN_B_1903_0101_PAF1.jpg" },
  "en-1": { title: "Beowulf Cotton MS Vitellius A XV f. 132r", author: "anonymous Anglo-Saxon poet", license: "Public domain", licenseUrl: "", source: "https://commons.wikimedia.org/wiki/File:Beowulf_Cotton_MS_Vitellius_A_XV_f._132r.jpg" },
  "en-2": { title: "Bayeux Tapestry scene57 Harold death", author: "Myrabella", license: "Public domain", licenseUrl: "", source: "https://commons.wikimedia.org/wiki/File:Bayeux_Tapestry_scene57_Harold_death.jpg" },
  "en-3": { title: "The Caxton Celebration - William Caxton showing specimens of his printing to Kin", author: "William Small", license: "Public domain", licenseUrl: "", source: "https://commons.wikimedia.org/wiki/File:The_Caxton_Celebration_-_William_Caxton_showing_specimens_of_his_printing_to_King_Edward_IV_and_his_Queen.jpg" },
  "en-4": { title: "Piccadilly Circus Tube Station West Entrance 2020", author: "Julian Herzog (Website)", license: "CC BY 4.0", licenseUrl: "https://creativecommons.org/licenses/by/4.0", source: "https://commons.wikimedia.org/wiki/File:Piccadilly_Circus_Tube_Station_West_Entrance_2020.jpg" },
  "es-1": { title: "Acueducto de Segovia 01", author: "David Corral Gadea", license: "CC BY-SA 3.0 es", licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/es/deed.en", source: "https://commons.wikimedia.org/wiki/File:Acueducto_de_Segovia_01.jpg" },
  "es-2": { title: "Pavillon Cour des Lions Alhambra Granada Spain", author: "Jebulon", license: "CC0", licenseUrl: "http://creativecommons.org/publicdomain/zero/1.0/deed.en", source: "https://commons.wikimedia.org/wiki/File:Pavillon_Cour_des_Lions_Alhambra_Granada_Spain.jpg" },
  "es-3": { title: "Antonio de Nebrija (1492) Gramática castellana", author: "Antonio de Nebrija (1444-1522)", license: "Public domain", licenseUrl: "", source: "https://commons.wikimedia.org/wiki/File:Antonio_de_Nebrija_(1492)_Gram%C3%A1tica_castellana.png" },
  "es-4": { title: "Madrid - Real Academia Española 1", author: "Zarateman", license: "CC0", licenseUrl: "http://creativecommons.org/publicdomain/zero/1.0/deed.en", source: "https://commons.wikimedia.org/wiki/File:Madrid_-_Real_Academia_Espa%C3%B1ola_1.JPG" },
  "fr-1": { title: "Nithardus, De dissensionibus filiorum Hludovici Pii libri quatuor (1-18r). Flodo", author: "Nithard (0800?-0844). Auteur du texte Flodoard de Reims (0894?-0966). Auteur du texte Nith", license: "Public domain", licenseUrl: "", source: "https://commons.wikimedia.org/wiki/File:Nithardus,_De_dissensionibus_filiorum_Hludovici_Pii_libri_quatuor_(1-18r)._Flodoardus_Remensis,Annales_(19v-46v)._-_btv1b84238417_(029_of_104).jpg" },
  "fr-2": { title: "Ordonnance de Villers-Cotterets (Titre)", author: "François Ier, roi de France (1494-1547)", license: "Public domain", licenseUrl: "", source: "https://commons.wikimedia.org/wiki/File:Ordonnance_de_Villers-Cotterets_(Titre).png" },
  "fr-3": { title: "Entrée Institut de France 23 quai de Conti", author: "Jebulon", license: "CC0", licenseUrl: "http://creativecommons.org/publicdomain/zero/1.0/deed.en", source: "https://commons.wikimedia.org/wiki/File:Entr%C3%A9e_Institut_de_France_23_quai_de_Conti.jpg" },
  "hi-1": { title: "Ashoka Edict 13 at Khalsi", author: "E. Senart Publication date 1891", license: "Public domain", licenseUrl: "", source: "https://commons.wikimedia.org/wiki/File:Ashoka_Edict_13_at_Khalsi.jpg" },
  "hi-2": { title: "Qutb Minar with Neem Tree", author: "Shikhers", license: "CC BY-SA 4.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0", source: "https://commons.wikimedia.org/wiki/File:Qutb_Minar_with_Neem_Tree.jpg" },
  "hi-3": { title: "Sansad Bhavan, Delhi, BNK", author: "Nikhilb239", license: "CC BY-SA 4.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0", source: "https://commons.wikimedia.org/wiki/File:Sansad_Bhavan,_Delhi,_BNK.jpg" },
  "it-1": { title: "Domenico-Di-Michelino-Dante-and-the-Three-Kingdoms", author: "Domenico di Michelino / After Alesso Baldovinetti", license: "CC0", licenseUrl: "http://creativecommons.org/publicdomain/zero/1.0/deed.en", source: "https://commons.wikimedia.org/wiki/File:Domenico-Di-Michelino-Dante-and-the-Three-Kingdoms.jpg" },
  "it-2": { title: "Ambito fiorentino, ritratto del petrarca", author: "Sailko", license: "CC BY 3.0", licenseUrl: "https://creativecommons.org/licenses/by/3.0", source: "https://commons.wikimedia.org/wiki/File:Ambito_fiorentino,_ritratto_del_petrarca.JPG" },
  "it-3": { title: "Rencontre entre Garibaldi et Vittorio Emanuele II", author: "The original uploader was Yugiz at French Wikipedia.", license: "Public domain", licenseUrl: "", source: "https://commons.wikimedia.org/wiki/File:Rencontre_entre_Garibaldi_et_Vittorio_Emanuele_II.jpg" },
  "ja-1": { title: "Shinpukuji-bon Kojiki (真福寺本古事記)", author: "Ken'yu (賢瑜), Koten Hozonkai (古典保存会)", license: "Public domain", licenseUrl: "", source: "https://commons.wikimedia.org/wiki/File:Shinpukuji-bon_Kojiki_(%E7%9C%9F%E7%A6%8F%E5%AF%BA%E6%9C%AC%E5%8F%A4%E4%BA%8B%E8%A8%98).png" },
  "ja-2": { title: "Murasaki-Shikibu-composing-Genji-Monogatari", author: "Tosa Mitsuoki (1617 - 1691)", license: "Public domain", licenseUrl: "", source: "https://commons.wikimedia.org/wiki/File:Murasaki-Shikibu-composing-Genji-Monogatari.png" },
  "ja-3": { title: "Emperor-Meiji-British-Museum2018", author: "Christelle Molinié", license: "CC BY-SA 4.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0", source: "https://commons.wikimedia.org/wiki/File:Emperor-Meiji-British-Museum2018.jpg" },
  "ja-4": { title: "Tokyo Shibuya Scramble Crossing 2018-10-09", author: "Benh LIEU SONG (Flickr)", license: "CC BY-SA 2.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/2.0", source: "https://commons.wikimedia.org/wiki/File:Tokyo_Shibuya_Scramble_Crossing_2018-10-09.jpg" },
  "kn-1": { title: "Halmidi inscription translation", author: "Dineshkannambadi at en.wikipedia", license: "CC BY-SA 3.0", licenseUrl: "http://creativecommons.org/licenses/by-sa/3.0/", source: "https://commons.wikimedia.org/wiki/File:Halmidi_inscription_translation.JPG" },
  "kn-2": { title: "Atakur memorial stone with inscription in old Kannada (949 C.E.)", author: "Holenarasipura", license: "CC BY-SA 3.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0", source: "https://commons.wikimedia.org/wiki/File:Atakur_memorial_stone_with_inscription_in_old_Kannada_(949_C.E.).jpg" },
  "kn-3": { title: "Basaveshwara statue in Gadag", author: "Lpp3535", license: "CC0", licenseUrl: "http://creativecommons.org/publicdomain/zero/1.0/deed.en", source: "https://commons.wikimedia.org/wiki/File:Basaveshwara_statue_in_Gadag.jpg" },
  "kn-4": { title: "Gate 3 (East), Vidhana Soudha (01)", author: "Moheen Reeyad", license: "CC BY-SA 4.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0", source: "https://commons.wikimedia.org/wiki/File:Gate_3_(East),_Vidhana_Soudha_(01).jpg" },
  "ta-1": { title: "ஒளவையார் (Avvaiyar)", author: "Valluvar Vallalar Vattam", license: "CC0", licenseUrl: "http://creativecommons.org/publicdomain/zero/1.0/deed.en", source: "https://commons.wikimedia.org/wiki/File:%E0%AE%92%E0%AE%B3%E0%AE%B5%E0%AF%88%E0%AE%AF%E0%AE%BE%E0%AE%B0%E0%AF%8D_(Avvaiyar).jpg" },
  "ta-2": { title: "Tamil Brahmi inscription Arittapatti JEG5887", author: "PJeganathan", license: "CC BY-SA 4.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0", source: "https://commons.wikimedia.org/wiki/File:Tamil_Brahmi_inscription_Arittapatti_JEG5887.JPG" },
  "ta-3": { title: "Thiruvalluvar Statue at Kanyakumari 02", author: "Darisi sumanth", license: "CC BY-SA 3.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0", source: "https://commons.wikimedia.org/wiki/File:Thiruvalluvar_Statue_at_Kanyakumari_02.jpg" },
  "te-1": { title: "Partial Side View of Maha Stupa at Amaravati", author: "Adityamadhav83", license: "CC BY-SA 3.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0", source: "https://commons.wikimedia.org/wiki/File:Partial_Side_View_of_Maha_Stupa_at_Amaravati.jpg" },
  "te-2": { title: "Ancient Telugu Inscription found at Srimukhalingam Temple, Srikakulam", author: "Vrpothina", license: "CC BY-SA 4.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0", source: "https://commons.wikimedia.org/wiki/File:Ancient_Telugu_Inscription_found_at_Srimukhalingam_Temple,_Srikakulam.jpg" },
  "te-3": { title: "Portrait of Nannayya", author: "రహ్మానుద్దీన్", license: "CC BY-SA 3.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0", source: "https://commons.wikimedia.org/wiki/File:Portrait_of_Nannayya.JPG" },
  "te-4": { title: "Buddha statue 11102016", author: "Nikhilb239", license: "CC BY-SA 4.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0", source: "https://commons.wikimedia.org/wiki/File:Buddha_statue_11102016.jpg" },
}

/** Moments are numbered from 1 in the order they appear in `LANGUAGE_HISTORY`. */
export const historyImageKey = (code: string, momentIndex: number) => `${code}-${momentIndex + 1}`
export const historyImageSrc = (code: string, momentIndex: number): string | null => {
  const key = historyImageKey(code, momentIndex)
  return key in HISTORY_IMAGES ? `/speaking/history/${key}.jpg` : null
}
