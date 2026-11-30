// MapEnvironment.js: Áp dụng ánh sáng, sương mù, thời tiết và cấu hình chất lượng đồ họa của map.
export const QUALITY_PRESETS = {
  low: { shadowEnabled: false, shadowMapSize: 512, maxEffects: 30, fogScale: 0.7 },
  balanced: { shadowEnabled: true, shadowMapSize: 1024, maxEffects: 80, fogScale: 1.0 },
  high: { shadowEnabled: true, shadowMapSize: 2048, maxEffects: 160, fogScale: 1.15 },
};

export class MapEnvironment {
  constructor(quality = 'balanced') {
    this.quality = QUALITY_PRESETS[quality] ? quality : 'balanced';
    this.currentLighting = null;
  }

  setQuality(quality) {
    if (QUALITY_PRESETS[quality]) {
      this.quality = quality;
    }
    return this.getPreset();
  }

  getPreset() {
    return QUALITY_PRESETS[this.quality] || QUALITY_PRESETS.balanced;
  }

  buildLightingConfig(pack, lightingJson = {}) {
    const preset = this.getPreset();
    const fogCfg = lightingJson.fog || {};
    const shadowsCfg = lightingJson.shadows || {};
    const enabledFog = fogCfg.enabled !== undefined ? Boolean(fogCfg.enabled) : Boolean(pack?.settings?.fog || pack?.features?.fog);
    const enabledShadows = shadowsCfg.enabled !== undefined
      ? Boolean(shadowsCfg.enabled) && preset.shadowEnabled
      : Boolean(pack?.settings?.shadows !== false) && preset.shadowEnabled;

    this.currentLighting = {
      ambientIntensity: typeof lightingJson.ambientIntensity === 'number' ? lightingJson.ambientIntensity : 0.75,
      sunIntensity: typeof lightingJson.sunIntensity === 'number' ? lightingJson.sunIntensity : 1.35,
      sunColor: lightingJson.sunColor || '#fff2dc',
      fog: {
        enabled: enabledFog,
        color: fogCfg.color || '#c8d2d8',
        near: (typeof fogCfg.near === 'number' ? fogCfg.near : 55) * preset.fogScale,
        far: (typeof fogCfg.far === 'number' ? fogCfg.far : 230) * preset.fogScale,
      },
      shadows: {
        enabled: enabledShadows,
        mapSize: preset.shadowMapSize,
      },
      weather: pack?.settings?.weather || 'clear',
      features: pack?.features || { rain: false, wind: false, dust: false, fog: false },
      maxEffects: Math.min(pack?.performance?.maxVisibleEffects || 80, preset.maxEffects),
    };
    return this.currentLighting;
  }
}
