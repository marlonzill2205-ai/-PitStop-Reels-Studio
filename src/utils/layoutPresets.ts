import type {
  EnterAnimationType,
  ExitAnimationType,
  LayoutPresetId,
  LoopAnimationType,
  OverlayId,
  OverlayMap,
  OverlayStyle,
  OverlayTransform,
  StudioState,
} from '../types/studio';
import { clampStudioElementsToAspectRatio } from './canvasRenderer';

export interface LayoutPresetDefinition {
  id: LayoutPresetId;
  name: string;
  description: string;
}

export const LAYOUT_PRESETS: LayoutPresetDefinition[] = [
  {
    id: 'reels-seguro',
    name: 'Reels Seguro',
    description: 'Cards e minimapa 100% dentro da área segura do Instagram Reels',
  },
  {
    id: 'resultado',
    name: 'Resultado da Especial',
    description: 'Destaque para Tempo Oficial, Média (km/h) e Pódio com Troféu',
  },
  {
    id: 'tracado',
    name: 'Traçado & Altimetria',
    description: 'Minimapa ampliado + perfil na base, centro livre para onboard',
  },
  {
    id: 'minimalista',
    name: 'Minimalista Limpo',
    description: 'Fundo transparente em todos os cards, apenas texto e traçado neon',
  },
  {
    id: 'dupla',
    name: 'Dupla & Equipe',
    description: 'Foco no carro, piloto, navegador, equipe e @Instagram',
  },
  {
    id: 'capa',
    name: 'Capa de Etapa (Pódio)',
    description: 'Cabeçalho e logo ampliados + destaque central de colocação',
  },
  {
    id: 'transmissao',
    name: 'TV WRC (Transmissão)',
    description: 'Localização GPS + Apresentação da Especial + Barra Inferior Oficial',
  },
];

function makeOverlay(
  x: number,
  y: number,
  scale: number,
  visible: boolean,
  bgStyle: OverlayStyle,
  enterAnimation: EnterAnimationType = 'none',
  loopAnimation: LoopAnimationType = 'none',
  exitAnimation: ExitAnimationType = 'none',
  startTime = 0,
  endTime: number | null = null
): OverlayTransform {
  return {
    x,
    y,
    scale,
    visible,
    bgStyle,
    startTime,
    endTime,
    enterAnimation,
    loopAnimation,
    exitAnimation,
  };
}

function baseHiddenExtras(prev: OverlayMap): Pick<
  OverlayMap,
  | 'gpsLocation'
  | 'stageSchedule'
  | 'stageIntro'
  | 'broadcastBar'
  | 'interviewHeadline'
  | 'eventWatermark'
  | 'eventSummary'
  | 'hudFooter'
  | 'hudSpeedometer'
  | 'hudGForce'
  | 'hudTimeDelta'
> {
  const keys: Array<
    | 'gpsLocation'
    | 'stageSchedule'
    | 'stageIntro'
    | 'broadcastBar'
    | 'interviewHeadline'
    | 'eventSummary'
    | 'hudFooter'
    | 'hudSpeedometer'
    | 'hudGForce'
    | 'hudTimeDelta'
  > = [
    'gpsLocation',
    'stageSchedule',
    'stageIntro',
    'broadcastBar',
    'interviewHeadline',
    'eventSummary',
    'hudFooter',
    'hudSpeedometer',
    'hudGForce',
    'hudTimeDelta',
  ];
  const out = {} as Pick<
    OverlayMap,
    | 'gpsLocation'
    | 'stageSchedule'
    | 'stageIntro'
    | 'broadcastBar'
    | 'interviewHeadline'
    | 'eventWatermark'
    | 'eventSummary'
    | 'hudFooter'
    | 'hudSpeedometer'
    | 'hudGForce'
    | 'hudTimeDelta'
  >;
  for (const k of keys) {
    out[k] = prev[k] ? { ...prev[k], visible: false } : makeOverlay(0.5, 0.48, 0.94, false, 'card', 'slide');
  }
  out.eventWatermark = prev.eventWatermark || makeOverlay(0.8, 0.78, 0.9, true, 'clean');
  return out;
}

export function applyLayoutPreset(prev: StudioState, presetId: LayoutPresetId): StudioState {
  const targetRatio = prev.aspectRatio || '9:16';
  const rawPreset = buildLayoutPreset916(prev, presetId);
  if (targetRatio === '9:16') return rawPreset;
  return clampStudioElementsToAspectRatio({ ...rawPreset, aspectRatio: '9:16' }, targetRatio);
}

function buildLayoutPreset916(prev: StudioState, presetId: LayoutPresetId): StudioState {
  const extrasHidden = baseHiddenExtras(prev.overlays);
  const keepTiming = (id: OverlayId, next: OverlayTransform): OverlayTransform => ({
    ...next,
    startTime: prev.overlays[id]?.startTime ?? next.startTime,
    endTime: prev.overlays[id]?.endTime ?? next.endTime,
  });

  switch (presetId) {
    case 'reels-seguro':
      return {
        ...prev,
        stageStats: {
          ...prev.stageStats,
          showTime: true,
          showAvgSpeed: true,
        },
        overlays: {
          ...extrasHidden,
          eventHeader: keepTiming('eventHeader', makeOverlay(0.5, 0.165, 0.88, true, 'card')),
          minimap: keepTiming('minimap', makeOverlay(0.71, 0.34, 0.86, true, 'clean')),
          stageStats: keepTiming('stageStats', makeOverlay(0.3, 0.54, 0.88, true, 'card', 'slide')),
          crewBadge: keepTiming('crewBadge', makeOverlay(0.34, 0.69, 0.88, true, 'card', 'slide')),
          podiumSeal: keepTiming('podiumSeal', makeOverlay(0.73, 0.69, 0.86, true, 'card', 'bounce')),
          elevationChart: keepTiming('elevationChart', makeOverlay(0.44, 0.75, 0.84, false, 'card')),
        },
      };

    case 'resultado':
      return {
        ...prev,
        stageStats: {
          ...prev.stageStats,
          showTime: true,
          showAvgSpeed: true,
        },
        crewBadge: {
          ...prev.crewBadge,
          placement: prev.crewBadge.placement || '1º',
        },
        overlays: {
          ...extrasHidden,
          eventHeader: keepTiming('eventHeader', makeOverlay(0.5, 0.085, 0.9, true, 'card')),
          minimap: keepTiming('minimap', makeOverlay(0.76, 0.27, 0.84, true, 'clean')),
          stageStats: keepTiming('stageStats', makeOverlay(0.5, 0.525, 1.1, true, 'card', 'slide')),
          crewBadge: keepTiming('crewBadge', makeOverlay(0.36, 0.725, 0.96, true, 'card', 'slide')),
          podiumSeal: keepTiming('podiumSeal', makeOverlay(0.83, 0.725, 0.96, true, 'card', 'bounce')),
          elevationChart: keepTiming('elevationChart', makeOverlay(0.5, 0.89, 0.94, true, 'card')),
        },
      };

    case 'tracado':
      return {
        ...prev,
        overlays: {
          ...extrasHidden,
          eventHeader: keepTiming('eventHeader', makeOverlay(0.5, 0.08, 0.88, true, 'clean')),
          minimap: keepTiming('minimap', makeOverlay(0.72, 0.255, 1.15, true, 'clean')),
          stageStats: keepTiming('stageStats', makeOverlay(0.3, 0.245, 0.84, true, 'card')),
          crewBadge: keepTiming('crewBadge', makeOverlay(0.36, 0.74, 0.88, false, 'card')),
          podiumSeal: keepTiming('podiumSeal', makeOverlay(0.82, 0.74, 0.9, false, 'card')),
          elevationChart: keepTiming('elevationChart', makeOverlay(0.5, 0.875, 1.02, true, 'card')),
        },
      };

    case 'minimalista':
      return {
        ...prev,
        overlays: {
          ...extrasHidden,
          eventHeader: keepTiming('eventHeader', makeOverlay(0.5, 0.085, 0.92, true, 'clean')),
          minimap: keepTiming('minimap', makeOverlay(0.74, 0.3, 1.0, true, 'clean')),
          stageStats: keepTiming('stageStats', makeOverlay(0.34, 0.6, 0.94, true, 'clean')),
          crewBadge: keepTiming('crewBadge', makeOverlay(0.35, 0.75, 0.92, true, 'clean')),
          podiumSeal: keepTiming('podiumSeal', makeOverlay(0.83, 0.75, 0.92, true, 'clean')),
          elevationChart: keepTiming('elevationChart', makeOverlay(0.5, 0.885, 0.96, true, 'clean')),
        },
      };

    case 'dupla':
      return {
        ...prev,
        overlays: {
          ...extrasHidden,
          eventHeader: keepTiming('eventHeader', makeOverlay(0.5, 0.085, 0.92, true, 'card')),
          minimap: keepTiming('minimap', makeOverlay(0.76, 0.26, 0.78, true, 'clean')),
          stageStats: keepTiming('stageStats', makeOverlay(0.34, 0.825, 0.88, true, 'card')),
          crewBadge: keepTiming('crewBadge', makeOverlay(0.5, 0.64, 1.24, true, 'card')),
          podiumSeal: keepTiming('podiumSeal', makeOverlay(0.82, 0.45, 0.95, false, 'card')),
          elevationChart: keepTiming('elevationChart', makeOverlay(0.5, 0.91, 0.9, false, 'card')),
        },
      };

    case 'capa':
      return {
        ...prev,
        crewBadge: {
          ...prev.crewBadge,
          placement: prev.crewBadge.placement || '1º',
        },
        overlays: {
          ...extrasHidden,
          eventHeader: keepTiming('eventHeader', makeOverlay(0.5, 0.115, 1.04, true, 'card')),
          minimap: keepTiming('minimap', makeOverlay(0.5, 0.33, 1.02, true, 'clean')),
          crewBadge: keepTiming('crewBadge', makeOverlay(0.36, 0.59, 1.04, true, 'card')),
          podiumSeal: keepTiming('podiumSeal', makeOverlay(0.83, 0.59, 1.08, true, 'card', 'bounce')),
          stageStats: keepTiming('stageStats', makeOverlay(0.5, 0.79, 0.98, true, 'card')),
          elevationChart: keepTiming('elevationChart', makeOverlay(0.5, 0.91, 0.92, false, 'card')),
        },
      };

    case 'transmissao':
      return {
        ...prev,
        overlays: {
          ...extrasHidden,
          eventHeader: makeOverlay(0.5, 0.08, 0.88, false, 'card'),
          minimap: makeOverlay(0.74, 0.3, 0.95, false, 'clean', 'slide'),
          stageStats: makeOverlay(0.34, 0.58, 0.92, false, 'card'),
          crewBadge: makeOverlay(0.35, 0.73, 0.94, false, 'card'),
          podiumSeal: makeOverlay(0.83, 0.73, 0.95, false, 'card'),
          elevationChart: makeOverlay(0.5, 0.87, 0.94, false, 'card'),
          gpsLocation: makeOverlay(0.4, 0.14, 0.95, true, 'clean', 'slide', 'none', 'slide-out', 0, 6),
          stageSchedule: makeOverlay(0.5, 0.5, 0.95, false, 'card', 'slide'),
          stageIntro: makeOverlay(0.5, 0.45, 0.94, true, 'card', 'zoom-in', 'none', 'fade-out', 0, 7),
          broadcastBar: makeOverlay(0.5, 0.855, 0.98, true, 'card', 'slide', 'none', 'slide-out', 0.4, 8),
          interviewHeadline: makeOverlay(
            0.5,
            0.73,
            0.96,
            false,
            'card',
            'typewriter',
            'none',
            'fade-out',
            0.4,
            8
          ),
          eventWatermark: extrasHidden.eventWatermark,
          eventSummary: makeOverlay(0.5, 0.48, 0.94, false, 'card', 'slide'),
        },
      };
  }
}
