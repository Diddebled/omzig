// Adds a sample deck shared with everyone, so Study and LAN play work without an API key.
// Safe to run more than once.
import { resolve } from "node:path";
import { openDb } from "../server/db.ts";
import { insertDeck } from "../server/decks.ts";
import type { QuestionDraft } from "../shared/question.ts";

const TITLE = "Formation of Earth";

const questions: QuestionDraft[] = [
  {
    type: "mcq",
    prompt: "About how old is Earth?",
    choices: ["4.5 million years", "4.5 billion years", "13.8 billion years", "450 million years"],
    answer: "4.5 billion years",
    accepted_answers: [],
    explanation: "Radiometric dating of meteorites and the oldest minerals puts Earth at about 4.54 billion years. 13.8 billion is the age of the universe.",
    source_quote: "Earth formed roughly 4.5 billion years ago from the disk of dust and gas around the young Sun.",
  },
  {
    type: "true_false",
    prompt: "Earth formed by accretion: dust and rock in the solar nebula clumped together into ever larger bodies.",
    choices: [],
    answer: "True",
    accepted_answers: [],
    explanation: "Grains stuck together into planetesimals, which collided and merged into protoplanets like the early Earth.",
    source_quote: "Through accretion, grains of dust clumped into planetesimals that collided and merged.",
  },
  {
    type: "fill",
    prompt: "The leading theory says the Moon formed when a Mars-sized body called ____ hit the early Earth.",
    choices: [],
    answer: "Theia",
    accepted_answers: [],
    explanation: "This is the giant-impact hypothesis. Debris from the collision collected in orbit and formed the Moon.",
    source_quote: "A Mars-sized protoplanet, Theia, struck the young Earth, and the debris formed the Moon.",
  },
  {
    type: "mcq",
    prompt: "Why did iron sink to form Earth's core?",
    choices: ["It is denser than rock", "It is magnetic", "It cooled first", "It came from the Moon"],
    answer: "It is denser than rock",
    accepted_answers: [],
    explanation: "While the young Earth was largely molten, dense iron and nickel sank toward the center. This is called planetary differentiation.",
    source_quote: "Heavy iron and nickel sank to the center while lighter silicate rock rose to form the mantle and crust.",
  },
  {
    type: "short",
    prompt: "What prevented Earth from becoming a runaway greenhouse like Venus?",
    choices: [],
    answer: "Liquid water oceans pulled carbon dioxide out of the air into rocks (the carbon cycle), and Earth is farther from the Sun.",
    accepted_answers: ["oceans absorbed CO2", "carbonate rocks locked up carbon", "farther from the Sun"],
    explanation: "Oceans dissolve CO2, and weathering locks it into carbonate rock, so it didn't pile up in the atmosphere.",
    source_quote: "Oceans and the rock cycle drew carbon dioxide out of the atmosphere and stored it in carbonate rocks.",
  },
  {
    type: "fill",
    prompt: "The first eon of Earth's history, named after the Greek underworld, is the ____ eon.",
    choices: [],
    answer: "Hadean",
    accepted_answers: ["Hadeon"],
    explanation: "The Hadean ran from Earth's formation to about 4 billion years ago, a time of intense impacts and a molten surface.",
    source_quote: "The Hadean eon, named for Hades, covers Earth's hellish first half-billion years.",
  },
  {
    type: "true_false",
    prompt: "Earth's early atmosphere was rich in free oxygen.",
    choices: [],
    answer: "False",
    accepted_answers: [],
    explanation: "The early atmosphere was mostly carbon dioxide, water vapor and nitrogen. Free oxygen built up much later, after photosynthesis began.",
    source_quote: "The first atmosphere held almost no free oxygen; that came billions of years later from photosynthesis.",
  },
  {
    type: "mcq",
    prompt: "Where did most of Earth's early atmosphere come from?",
    choices: ["Volcanic outgassing", "The solar wind", "The Moon", "Photosynthesis"],
    answer: "Volcanic outgassing",
    accepted_answers: [],
    explanation: "Volcanoes released gases trapped in the interior, such as water vapor, CO2 and nitrogen, building a secondary atmosphere.",
    source_quote: "Volcanic outgassing released water vapor, carbon dioxide and nitrogen from the interior.",
  },
  {
    type: "fill",
    prompt: "The oldest known minerals on Earth are tiny crystals of ____ from Western Australia.",
    choices: [],
    answer: "zircon",
    accepted_answers: ["zircons"],
    explanation: "Zircon crystals from the Jack Hills are about 4.4 billion years old and hint that liquid water existed very early.",
    source_quote: "Zircon grains from the Jack Hills of Western Australia date to about 4.4 billion years.",
  },
  {
    type: "mcq",
    prompt: "What caused the Great Oxidation Event?",
    choices: ["Cyanobacteria doing photosynthesis", "A comet impact", "Volcanic eruptions", "The Moon's formation"],
    answer: "Cyanobacteria doing photosynthesis",
    accepted_answers: [],
    explanation: "About 2.4 billion years ago, oxygen made by cyanobacteria began to accumulate in the atmosphere.",
    source_quote: "Around 2.4 billion years ago, oxygen from photosynthesizing cyanobacteria began to accumulate.",
  },
  {
    type: "true_false",
    prompt: "Earth's oceans may have formed partly from water delivered by asteroids and comets.",
    choices: [],
    answer: "True",
    accepted_answers: [],
    explanation: "Water came both from volcanic outgassing and from water-rich asteroids and comets that struck the young planet.",
    source_quote: "Some of the water likely arrived on asteroids and comets; the rest was outgassed from the interior.",
  },
  {
    type: "short",
    prompt: "Why is Earth layered into a core, mantle and crust?",
    choices: [],
    answer: "When the early Earth was molten, denser materials like iron sank to the center and lighter rock rose, separating the planet into layers by density.",
    accepted_answers: ["differentiation by density", "heavy sank, light rose"],
    explanation: "This sorting by density is called planetary differentiation.",
    source_quote: "Heavy iron and nickel sank to the center while lighter silicate rock rose to form the mantle and crust.",
  },
];

const db = openDb(resolve(import.meta.dirname, "../data/omzig.db"));
const now = new Date();

let owner = db.prepare("SELECT id FROM profiles WHERE nickname = 'Omzig' AND token IS NULL").get() as { id: number } | undefined;
if (!owner) {
  owner = db
    .prepare("INSERT INTO profiles (token, nickname, recovery_code, created_at, last_seen_at) VALUES (NULL, 'Omzig', NULL, ?, ?) RETURNING id")
    .get(now.toISOString(), now.toISOString()) as { id: number };
}

const existing = db.prepare("SELECT id FROM decks WHERE owner_id = ? AND title = ?").get(owner.id, TITLE);
if (existing) {
  console.log(`"${TITLE}" is already seeded.`);
} else {
  const id = insertDeck(db, owner.id, { title: TITLE, sourceLabel: "Sample deck", visibility: "everyone", questions }, now);
  console.log(`Seeded "${TITLE}" (deck ${id}, ${questions.length} questions), shared with everyone.`);
}
