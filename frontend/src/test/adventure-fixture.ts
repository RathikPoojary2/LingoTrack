import type { SpeakingAdventure, SpeakingCharacter, SpeakingQuest } from '../api/types'

/** A small copy of what GET /speaking/adventure returns (the real data lives on the server), enough to drive the Speaking Adventure screens. */
export const CHARACTERS: SpeakingCharacter[] = [
  { id: 'sherlock', name: 'Sherlock Holmes', title: 'Consulting detective', description: 'The sharpest observer in London.', personality: 'intelligent, analytical, observant and curious', style: 'precise', topics: ['Mystery solving', 'Reasoning', 'Asking questions', 'Storytelling'], scenarios: ['free', 'daily'], min_level: 'B1', max_level: 'C2', voice: 'Charon', avatar: 'sherlock' },
  { id: 'hermione', name: 'Hermione Granger', title: 'Brilliant student and tutor', description: 'A bright, patient friend who loves explaining.', personality: 'intelligent, friendly, patient and knowledgeable', style: 'clear', topics: ['Grammar', 'Vocabulary', 'Education', 'Explanations'], scenarios: ['daily', 'free'], min_level: 'A1', max_level: 'C2', voice: 'Leda', avatar: 'hermione' },
  { id: 'jack', name: 'Jack Sparrow', title: 'Charming sea captain', description: 'A roguish, funny captain with a story for everything.', personality: 'funny, adventurous, unpredictable and expressive', style: 'playful', topics: ['Everyday conversations', 'Travel', 'Storytelling', 'Humour'], scenarios: ['daily', 'travel', 'free'], min_level: 'A1', max_level: 'C2', voice: 'Puck', avatar: 'jack' },
  { id: 'tony', name: 'Tony Stark', title: 'Genius inventor', description: 'A confident, quick-witted inventor.', personality: 'confident, witty, innovative and ambitious', style: 'quick', topics: ['Technology', 'Interviews', 'Business', 'Innovation', 'Advanced discussions'], scenarios: ['interview', 'free'], min_level: 'B1', max_level: 'C2', voice: 'Orus', avatar: 'tony' },
]

export const MERCHANT: SpeakingQuest = {
  id: 'village-merchant', location_id: 'village', title: 'Buy something from the merchant', description: 'Choose an item at Mira\'s stall and agree a fair price.', level: 'A1',
  character_id: 'jack', scenario: 'shopping', objectives: ['Ask for an item', 'Ask the price', 'Agree to buy or say no politely'], completion: 'The learner asks for an item, asks the price and decides.',
  vocabulary_topics: ['food and goods', 'numbers and prices'], hints: ['Point at something and ask how much it is.', 'Say thank you when you finish.'], reward: { xp: 20, awarded: false }, min_learner_turns: 3,
}
export const INTRODUCE: SpeakingQuest = {
  id: 'village-introduce', location_id: 'village', title: 'Introduce yourself', description: 'Meet a new friend at the fountain.', level: 'A1', character_id: 'hermione', scenario: 'introduce',
  objectives: ['Say your name', 'Say where you are from'], completion: 'Name and origin given.', vocabulary_topics: ['greetings'], hints: [], reward: { xp: 20, awarded: false }, min_learner_turns: 3,
}
export const HOTEL: SpeakingQuest = {
  id: 'harbour-hotel', location_id: 'harbour', title: 'Book a hotel room', description: 'Find a room at the harbour hotel.', level: 'A2', character_id: 'jack', scenario: 'travel',
  objectives: ['Say how many nights', 'Say how many people'], completion: 'Nights and guests given.', vocabulary_topics: ['dates'], hints: [], reward: { xp: 20, awarded: false }, min_learner_turns: 3,
}

export const ADVENTURE: SpeakingAdventure = {
  learner_level: 'A1', recommended_location: 'village', default_character: 'hermione', progress_tracking: false, characters: CHARACTERS,
  locations: [
    { id: 'village', name: 'Whispering Village', tagline: 'Where every journey begins', description: 'A sleepy village.', level_from: 'A1', level_to: 'A2', order: 1, recommended: true, quests: [INTRODUCE, MERCHANT] },
    { id: 'harbour', name: "Traveller's Harbour", tagline: 'Tickets, rooms and open seas', description: 'A busy harbour.', level_from: 'A2', level_to: 'B1', order: 2, recommended: false, quests: [HOTEL] },
    { id: 'academy', name: 'Royal Academy', tagline: 'Speak with confidence', description: 'A grand academy.', level_from: 'B1', level_to: 'B2', order: 3, recommended: false, quests: [] },
    { id: 'forest', name: 'Enchanted Forest', tagline: 'Stories among the trees', description: 'A glowing forest.', level_from: 'B2', level_to: 'C1', order: 4, recommended: false, quests: [] },
    { id: 'citadel', name: "Dragon's Citadel", tagline: 'The final challenge', description: 'A mountain fortress.', level_from: 'C1', level_to: 'C2', order: 5, recommended: false, quests: [] },
  ],
}
