import { CharacterDef, CharacterId } from './types';

/**
 * Los 8 personajes jugables de Emil vs Jariko.
 * Puedes cambiar `name` y `alias` por los nombres de tus amigos cuando quieras.
 */
export const CHARACTERS: CharacterDef[] = [
  {
    id: 'emil',
    name: 'EMIL',
    alias: 'La Rata',
    emoji: '🐀',
    color: '#9ca3af',
    accentColor: '#dc2626',
    tagline: 'Rápido, tramposo y con banda ninja roja.',
    specialName: 'Queso Explosivo',
    specialDesc: 'Lanza una cuña gigante de queso tóxico que explota al impactar.',
    beastName: 'CERBERO RATA',
    beastColor: '#ef4444',
    weaponName: 'La Chancleta',
    weaponCallout: '¡CHANCLETAZO! 🩴',
    homingName: 'Queso Misil Rastreador 🧀',
    winPhrases: [
      '¡Emil se robó el queso, la esquina y la dignidad de todos! 🧀🐀',
      '¡Con esa banda roja nadie se salva en el patio! 🐀🔥',
      '¡A correr que Emil anda suelto buscando queso! 🧀💨'
    ],
    stats: {
      hp: 100,
      speed: 8.4,
      jump: 13.5,
      weight: 0.92,
      fastDmg: 7,
      heavyDmg: 14,
      specialDmg: 24,
      reach: 1.75
    }
  },
  {
    id: 'jariko',
    name: 'JARIKO',
    alias: 'La Cigua Palmera',
    emoji: '🐦',
    color: '#8b7355',
    accentColor: '#fb923c',
    tagline: 'Ágil, aéreo y siempre con sus lentes oscuros.',
    specialName: 'Tormenta de Plumas',
    specialDesc: 'Dispara una ráfaga de 4 plumas afiladas mientras salta.',
    beastName: 'FÉNIX SOLAR',
    beastColor: '#f97316',
    weaponName: 'La Escoba',
    weaponCallout: '¡ESCOBAZO! 🧹',
    homingName: 'Pluma Misil Rastreadora 🪶',
    winPhrases: [
      '¡Jariko se puso los lentes y picoteó sin compasión! 🪶🐦',
      '¡La cigua palmera reina en el patio! ¡Pío, pío, K.O.! 👑',
      '¡Volando bajito y repartiendo picotazos! 🐦⚡'
    ],
    stats: {
      hp: 95,
      speed: 8.8,
      jump: 15.0,
      weight: 0.85,
      fastDmg: 6,
      heavyDmg: 12,
      specialDmg: 9,
      reach: 1.85
    }
  },
  {
    id: 'chichi',
    name: 'CHICHI',
    alias: 'El Gallo Loco',
    emoji: '🐓',
    color: '#ef4444',
    accentColor: '#facc15',
    tagline: 'Peleonero de traba, cresta gigante y espuelas de oro.',
    specialName: 'Espuelazo Tornado',
    specialDesc: 'Gira a toda velocidad golpeando a todos los cercanos.',
    beastName: 'BASILISCO DE ORO',
    beastColor: '#facc15',
    weaponName: 'Plátano Verde',
    weaponCallout: '¡PLATANAZO! 🍌',
    homingName: 'Espuela Fénix Rastreadora 🔥',
    winPhrases: [
      '¡Kikirikí! ¡Chichi ganó en la traba sin sudar! 🐓🏆',
      '¡Con esas espuelas no hay patio que aguante! 🐓🔥',
      '¡El gallo loco cantó victoria antes del amanecer! 🌅'
    ],
    stats: {
      hp: 105,
      speed: 8.1,
      jump: 14.0,
      weight: 1.0,
      fastDmg: 8,
      heavyDmg: 16,
      specialDmg: 22,
      reach: 1.9
    }
  },
  {
    id: 'melo',
    name: 'MELO',
    alias: 'La Chiva Terca',
    emoji: '🐐',
    color: '#e5e7eb',
    accentColor: '#eab308',
    tagline: 'Tanque pesado. Si baja los cuernos, apártate.',
    specialName: 'Cabezazo de Motor',
    specialDesc: 'Embestida imparable con los cuernos que manda volando.',
    beastName: 'MINOTAURO TITÁN',
    beastColor: '#dc2626',
    weaponName: 'El Pilón',
    weaponCallout: '¡PILONAZO! 🪵',
    homingName: 'Cuerno Sónico Buscador 🐐',
    winPhrases: [
      '¡Melo metió cabeza y barrió el patio entero! 🐐💥',
      '¡Más terco que una chiva en medio de la calle! 🐐👑',
      '¡Ni el muro aguantó ese cabezazo! 🧱💨'
    ],
    stats: {
      hp: 130,
      speed: 6.9,
      jump: 12.2,
      weight: 1.38,
      fastDmg: 9,
      heavyDmg: 19,
      specialDmg: 28,
      reach: 1.95
    }
  },
  {
    id: 'boby',
    name: 'BOBY',
    alias: 'El Viralata',
    emoji: '🐕',
    color: '#d97706',
    accentColor: '#38bdf8',
    tagline: 'Callejero, duro de tumbar y con hueso en boca.',
    specialName: 'Hueso Búmeran',
    specialDesc: 'Lanza un hueso gigante giratorio de alto impacto.',
    beastName: 'FENRIR LOBO DIVINO',
    beastColor: '#38bdf8',
    weaponName: 'Botellón de Agua',
    weaponCallout: '¡BOTELLONAZO! 💧',
    homingName: 'Hueso Plasma Rastreador 🦴',
    winPhrases: [
      '¡Boby marcó territorio en todo el patio! 🐕🦴',
      '¡Viralata fino, callejero y campeón! 🐕🏆',
      '¡Guau! ¡Se quedaron sin hueso y sin vida! 🦴💥'
    ],
    stats: {
      hp: 112,
      speed: 8.0,
      jump: 13.4,
      weight: 1.08,
      fastDmg: 7,
      heavyDmg: 15,
      specialDmg: 23,
      reach: 1.8
    }
  },
  {
    id: 'rana',
    name: 'RANA',
    alias: 'El Sapo Tiguerón',
    emoji: '🐸',
    color: '#22c55e',
    accentColor: '#a855f7',
    tagline: 'Salta altísimo con gorra pa’ atrás y cadena.',
    specialName: 'Lengüetazo Trampa',
    specialDesc: 'Dispara un proyectil pegajoso de súper largo alcance.',
    beastName: 'KRAKEN ANCESTRAL',
    beastColor: '#a855f7',
    weaponName: 'Bate de Pelota',
    weaponCallout: '¡JONRÓN! ⚾',
    homingName: 'Burbuja Ácida Buscadora 🫧',
    winPhrases: [
      '¡Croac! ¡El sapo tiguerón los dejó viendo estrellitas! 🐸✨',
      '¡Saltando por encima de todos con flow! 🐸🧢',
      '¡Ese lengüetazo llegó desde la otra esquina! 🐸💥'
    ],
    stats: {
      hp: 98,
      speed: 7.7,
      jump: 16.2,
      weight: 0.88,
      fastDmg: 7,
      heavyDmg: 13,
      specialDmg: 21,
      reach: 2.0
    }
  },
  {
    id: 'lola',
    name: 'LOLA',
    alias: 'La Iguana Verde',
    emoji: '🦎',
    color: '#10b981',
    accentColor: '#f472b6',
    tagline: 'Cola larga, lentes rosas y golpes sísmicos.',
    specialName: 'Coletazo Sísmico',
    specialDesc: 'Onda expansiva en el suelo que levanta a los rivales.',
    beastName: 'DRAGÓN QUETZAL',
    beastColor: '#10b981',
    weaponName: 'El Caldero',
    weaponCallout: '¡CALDERAZO! 🍳',
    homingName: 'Mango Explosivo Buscador 🥭',
    winPhrases: [
      '¡Lola dio un coletazo y tembló el barrio entero! 🦎🌋',
      '¡Con estilo y escamas, nadie le aguanta el paso! 🦎🕶️',
      '¡Directo del árbol de mango a campeona! 🥭👑'
    ],
    stats: {
      hp: 108,
      speed: 7.9,
      jump: 13.6,
      weight: 1.05,
      fastDmg: 7,
      heavyDmg: 16,
      specialDmg: 24,
      reach: 2.15
    }
  },
  {
    id: 'michi',
    name: 'MICHI',
    alias: 'El Gato Callejero',
    emoji: '🐱',
    color: '#334155',
    accentColor: '#c084fc',
    tagline: 'Velocidad absurda, combos rápidos y 7 vidas de actitud.',
    specialName: 'Zarpazo Relámpago',
    specialDesc: 'Corte eléctrico veloz que atraviesa y electrocuta.',
    beastName: 'QUIMERA RELÁMPAGO',
    beastColor: '#c084fc',
    weaponName: 'Botella Fría',
    weaponCallout: '¡FRIAZO! 🍾',
    homingName: 'Shuriken Callejero ✴️',
    winPhrases: [
      '¡Miau! ¡Michi los arañó antes de que parpadearan! 🐱⚡',
      '¡El rey de los techos de zinc! 🐱👑',
      '¡Combo tras combo y todavía le quedan 6 vidas! 🐱🔥'
    ],
    stats: {
      hp: 90,
      speed: 9.6,
      jump: 14.8,
      weight: 0.82,
      fastDmg: 6,
      heavyDmg: 13,
      specialDmg: 22,
      reach: 1.75
    }
  }
];

export const CHARACTER_MAP: Record<CharacterId, CharacterDef> = Object.fromEntries(
  CHARACTERS.map((c) => [c.id, c])
) as Record<CharacterId, CharacterDef>;

const CUSTOM_NAMES_KEY = 'emil_vs_jariko_custom_chars_v1';
const DEFAULT_NAMES: Record<CharacterId, { name: string; alias: string }> = Object.fromEntries(
  CHARACTERS.map((c) => [c.id, { name: c.name, alias: c.alias }])
) as Record<CharacterId, { name: string; alias: string }>;

export function loadCustomCharacterNames() {
  try {
    const raw = localStorage.getItem(CUSTOM_NAMES_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw) as Partial<Record<CharacterId, { name?: string; alias?: string }>>;
    for (const c of CHARACTERS) {
      const ov = saved[c.id];
      if (ov?.name && ov.name.trim()) c.name = ov.name.trim().slice(0, 16);
      if (ov?.alias && ov.alias.trim()) c.alias = ov.alias.trim().slice(0, 22);
    }
  } catch {
    // ignore
  }
}

export function saveCustomCharacterNames() {
  try {
    const data = Object.fromEntries(CHARACTERS.map((c) => [c.id, { name: c.name, alias: c.alias }]));
    localStorage.setItem(CUSTOM_NAMES_KEY, JSON.stringify(data));
  } catch {
    // ignore
  }
}

export function renameCharacter(id: CharacterId, name: string, alias: string) {
  const c = CHARACTER_MAP[id];
  if (!c) return;
  if (name.trim()) c.name = name.trim().slice(0, 16);
  if (alias.trim()) c.alias = alias.trim().slice(0, 22);
  saveCustomCharacterNames();
}

export function resetCharacterNames() {
  for (const c of CHARACTERS) {
    c.name = DEFAULT_NAMES[c.id].name;
    c.alias = DEFAULT_NAMES[c.id].alias;
  }
  try {
    localStorage.removeItem(CUSTOM_NAMES_KEY);
  } catch {
    // ignore
  }
}

loadCustomCharacterNames();

export function getCharacter(id: CharacterId): CharacterDef {
  return CHARACTER_MAP[id] || CHARACTERS[0];
}
