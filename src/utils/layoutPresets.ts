import type { LayoutPresetId, StudioState } from '../types/studio';

export interface LayoutPresetDefinition {
  id: LayoutPresetId;
  name: string;
  description: string;
}

export const LAYOUT_PRESETS: LayoutPresetDefinition[] = [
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
];

export function applyLayoutPreset(prev: StudioState, presetId: LayoutPresetId): StudioState {
  switch (presetId) {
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
          eventHeader: { x: 0.5, y: 0.085, scale: 0.9, visible: true, bgStyle: 'card' },
          minimap: { x: 0.76, y: 0.27, scale: 0.84, visible: true, bgStyle: 'clean' },
          stageStats: { x: 0.5, y: 0.54, scale: 1.16, visible: true, bgStyle: 'card' },
          crewBadge: { x: 0.5, y: 0.725, scale: 1.06, visible: true, bgStyle: 'card' },
          elevationChart: { x: 0.5, y: 0.89, scale: 0.94, visible: true, bgStyle: 'card' },
        },
      };

    case 'tracado':
      return {
        ...prev,
        overlays: {
          eventHeader: { x: 0.5, y: 0.08, scale: 0.88, visible: true, bgStyle: 'clean' },
          minimap: { x: 0.72, y: 0.255, scale: 1.15, visible: true, bgStyle: 'clean' },
          stageStats: { x: 0.30, y: 0.245, scale: 0.84, visible: true, bgStyle: 'card' },
          crewBadge: { x: 0.5, y: 0.74, scale: 0.88, visible: false, bgStyle: 'card' },
          elevationChart: { x: 0.5, y: 0.875, scale: 1.02, visible: true, bgStyle: 'card' },
        },
      };

    case 'minimalista':
      return {
        ...prev,
        overlays: {
          eventHeader: { x: 0.5, y: 0.085, scale: 0.92, visible: true, bgStyle: 'clean' },
          minimap: { x: 0.74, y: 0.30, scale: 1.0, visible: true, bgStyle: 'clean' },
          stageStats: { x: 0.34, y: 0.61, scale: 0.95, visible: true, bgStyle: 'clean' },
          crewBadge: { x: 0.36, y: 0.75, scale: 0.94, visible: true, bgStyle: 'clean' },
          elevationChart: { x: 0.5, y: 0.885, scale: 0.96, visible: true, bgStyle: 'clean' },
        },
      };

    case 'dupla':
      return {
        ...prev,
        overlays: {
          eventHeader: { x: 0.5, y: 0.085, scale: 0.92, visible: true, bgStyle: 'card' },
          minimap: { x: 0.76, y: 0.26, scale: 0.78, visible: true, bgStyle: 'clean' },
          stageStats: { x: 0.34, y: 0.825, scale: 0.88, visible: true, bgStyle: 'card' },
          crewBadge: { x: 0.5, y: 0.64, scale: 1.24, visible: true, bgStyle: 'card' },
          elevationChart: { x: 0.5, y: 0.91, scale: 0.9, visible: false, bgStyle: 'card' },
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
          eventHeader: { x: 0.5, y: 0.115, scale: 1.06, visible: true, bgStyle: 'card' },
          minimap: { x: 0.5, y: 0.33, scale: 1.02, visible: true, bgStyle: 'clean' },
          crewBadge: { x: 0.5, y: 0.59, scale: 1.24, visible: true, bgStyle: 'card' },
          stageStats: { x: 0.5, y: 0.79, scale: 0.98, visible: true, bgStyle: 'card' },
          elevationChart: { x: 0.5, y: 0.91, scale: 0.92, visible: false, bgStyle: 'card' },
        },
      };
  }
}
