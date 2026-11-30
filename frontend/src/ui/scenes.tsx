import {
  Apple, ArrowLeft, ArrowRight, ArrowUp, Baby, BedDouble, BookOpen, Building2, CalendarDays, Coffee, Droplet, Euro, Hand, Hash,
  House, Landmark, Mailbox, MessagesSquare, Milk, Receipt, School, ShoppingCart, Star, Sun, TrainFront, TreePine, UserRound, Users,
  Utensils, Wheat, DoorOpen, Armchair, Backpack, LayoutGrid, Heart, Sunrise, Moon, MessageCircleQuestion, Check, X, Ban, Languages,
  Mic, Briefcase, Cake, type LucideIcon,
} from 'lucide-react'

export { RegionScene, HeroWorld, WorldBackdrop, Sparkles, sceneForSection, type SceneKind } from './worlds'

/* ------------------------------------------------------------------------------------------------------------------
   Unit icons (by unit slug) and word icons (by English meaning or German word). Purely illustrative cues that make cards
   and map stops easier to recognise; they never reveal an answer on their own (the same icon set is used for wrong
   options too, and unmatched words simply show a letter).
   ------------------------------------------------------------------------------------------------------------------ */
const UNIT_ICONS: Record<string, LucideIcon> = {
  greetings: Hand,
  introductions: UserRound,
  'people-and-family': Users,
  numbers: Hash,
  'food-and-drink': Utensils,
  'around-the-house': House,
  'days-and-time': CalendarDays,
  'places-in-town': Building2,
  'at-the-cafe': Coffee,
  'simple-conversations': MessagesSquare,
}
export function unitIcon(slug: string): LucideIcon {
  return UNIT_ICONS[slug] ?? Star
}

const WORD_ICONS: Record<string, LucideIcon> = {
  water: Droplet, wasser: Droplet, bread: Wheat, brot: Wheat, apple: Apple, apfel: Apple, milk: Milk, milch: Milk,
  coffee: Coffee, kaffee: Coffee, tea: Coffee, tee: Coffee, cheese: Utensils, käse: Utensils, 'to eat': Utensils, essen: Utensils,
  'to drink': Droplet, trinken: Droplet, house: House, haus: House, room: LayoutGrid, zimmer: LayoutGrid, table: Utensils, tisch: Utensils,
  chair: Armchair, stuhl: Armchair, door: DoorOpen, tür: DoorOpen, window: LayoutGrid, fenster: LayoutGrid, bed: BedDouble, bett: BedDouble,
  book: BookOpen, buch: BookOpen, bag: Backpack, tasche: Backpack, city: Building2, stadt: Building2, street: Mailbox, straße: Mailbox,
  'train station': TrainFront, bahnhof: TrainFront, school: School, schule: School, park: TreePine, supermarket: ShoppingCart,
  supermarkt: ShoppingCart, left: ArrowLeft, links: ArrowLeft, right: ArrowRight, rechts: ArrowRight, 'straight ahead': ArrowUp,
  geradeaus: ArrowUp, waiter: Briefcase, kellner: Briefcase, menu: BookOpen, speisekarte: BookOpen, bill: Receipt, rechnung: Receipt,
  euro: Euro, 'to pay': Euro, zahlen: Euro, 'to order': MessagesSquare, bestellen: MessagesSquare, delicious: Cake, lecker: Cake,
  'excuse me': MessageCircleQuestion, entschuldigung: MessageCircleQuestion, yes: Check, ja: Check, no: X, nein: X, not: Ban, nicht: Ban,
  'to speak': Mic, sprechen: Mic, german: Languages, deutsch: Languages, 'to understand': Languages, verstehen: Languages,
  father: UserRound, vater: UserRound, mother: UserRound, mutter: UserRound, brother: Users, bruder: Users, sister: Users, schwester: Users,
  child: Baby, kind: Baby, family: Users, familie: Users, friend: Heart, freund: Heart, man: UserRound, mann: UserRound, woman: UserRound,
  frau: UserRound, today: Sun, heute: Sun, tomorrow: Sunrise, morgen: Sunrise, morning: Sunrise, 'good evening': Moon,
  'guten abend': Moon, hello: Hand, hallo: Hand, 'thank you': Heart, danke: Heart, goodbye: Hand, 'auf wiedersehen': Hand,
  monday: CalendarDays, tuesday: CalendarDays, wednesday: CalendarDays, thursday: CalendarDays, friday: CalendarDays,
  saturday: CalendarDays, sunday: CalendarDays, montag: CalendarDays, dienstag: CalendarDays, mittwoch: CalendarDays,
  donnerstag: CalendarDays, freitag: CalendarDays, samstag: CalendarDays, sonntag: CalendarDays, landmark: Landmark,
}
export function wordIcon(text: string): LucideIcon | null {
  return WORD_ICONS[text.trim().toLowerCase()] ?? null
}

const NUMBER_GLYPHS: Record<string, string> = {
  one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10',
  eins: '1', zwei: '2', drei: '3', vier: '4', fünf: '5', sechs: '6', sieben: '7', acht: '8', neun: '9', zehn: '10',
}
/** A short glyph for number words (digits), used as card art where there is no icon. Same treatment for every option. */
export function wordGlyph(text: string): string | null {
  return NUMBER_GLYPHS[text.trim().toLowerCase()] ?? null
}
