export type StageId = 'patio' | 'playa' | 'volcan' | 'ring' | 'azotea';

export interface PlatformDef {
  x: number;
  y: number;
  w: number;
  passThrough: boolean; // Smash-style jump-through platform
}

export interface StageDef {
  id: StageId;
  name: string;
  emoji: string;
  desc: string;
  floorHalfW: number; // Main floor half-width (fighters fall off past this in Smash / Ring-Out!)
  platforms: PlatformDef[];
}

export const STAGES: StageDef[] = [
  {
    id: 'patio',
    name: 'Patio Dominicano',
    emoji: '🏘️',
    desc: 'Casas de zinc, colmado, palmas y 3 plataformas de madera.',
    floorHalfW: 12.0,
    platforms: [
      { x: -5.8, y: 3.0, w: 4.4, passThrough: true },
      { x: 5.8, y: 3.0, w: 4.4, passThrough: true },
      { x: 0.0, y: 5.6, w: 4.6, passThrough: true }
    ]
  },
  {
    id: 'playa',
    name: 'Playa Boca Chica',
    emoji: '🏖️',
    desc: 'Mar turquesa, arena, sombrillas y muelles flotantes.',
    floorHalfW: 12.5,
    platforms: [
      { x: -6.5, y: 2.8, w: 4.6, passThrough: true },
      { x: 0.0, y: 4.4, w: 5.0, passThrough: true },
      { x: 6.5, y: 2.8, w: 4.6, passThrough: true }
    ]
  },
  {
    id: 'volcan',
    name: 'Volcán Infierno',
    emoji: '🌋',
    desc: 'Lago de lava ardiente, rocas de obsidiana y plataformas volcánicas.',
    floorHalfW: 11.5,
    platforms: [
      { x: -5.2, y: 3.2, w: 4.0, passThrough: true },
      { x: 5.2, y: 3.2, w: 4.0, passThrough: true },
      { x: 0.0, y: 6.0, w: 4.2, passThrough: true }
    ]
  },
  {
    id: 'ring',
    name: 'Ring del Barrio',
    emoji: '🏟️',
    desc: 'Cuadrilátero con luces de estadio y tarimas altas.',
    floorHalfW: 11.2,
    platforms: [
      { x: -4.8, y: 3.4, w: 4.2, passThrough: true },
      { x: 4.8, y: 3.4, w: 4.2, passThrough: true }
    ]
  },
  {
    id: 'azotea',
    name: 'Azotea Nocturna',
    emoji: '🏙️',
    desc: 'Estilo Final Destination: cielo estrellado, luna y duelo puro.',
    floorHalfW: 11.8,
    platforms: [
      { x: 0.0, y: 3.8, w: 5.2, passThrough: true }
    ]
  }
];

export const STAGE_MAP: Record<StageId, StageDef> = Object.fromEntries(
  STAGES.map((s) => [s.id, s])
) as Record<StageId, StageDef>;

export function getStage(id: StageId): StageDef {
  return STAGE_MAP[id] || STAGES[0];
}
