const { withGradleProperties, withMainActivity } = require('@expo/config-plugins');

/**
 * Ensures Google Play production optimizations are applied during EAS prebuild
 * (even when /android is excluded via .easignore):
 * 1. Enables R8 full mode (android.enableR8.fullMode=true) for DEX obfuscation & shrinking.
 * 2. Enables edgeToEdgeEnabled=true in gradle.properties.
 * 3. Calls androidx.activity.enableEdgeToEdge() inside MainActivity.onCreate for Android < 15 compatibility.
 */
function withAndroidPlayOptimizations(config) {
  config = withGradleProperties(config, (cfg) => {
    const propsToEnsure = [
      { key: 'android.enableR8.fullMode', value: 'true' },
      { key: 'edgeToEdgeEnabled', value: 'true' },
    ];

    for (const prop of propsToEnsure) {
      const existing = cfg.modResults.find(
        (item) => item.type === 'property' && item.key === prop.key
      );
      if (existing) {
        existing.value = prop.value;
      } else {
        cfg.modResults.push({
          type: 'property',
          key: prop.key,
          value: prop.value,
        });
      }
    }

    return cfg;
  });

  config = withMainActivity(config, (cfg) => {
    let contents = cfg.modResults.contents;

    if (!contents.includes('import androidx.activity.enableEdgeToEdge')) {
      contents = contents.replace(
        'import android.os.Bundle',
        'import android.os.Bundle\nimport androidx.activity.enableEdgeToEdge'
      );
    }

    if (!contents.includes('enableEdgeToEdge()')) {
      contents = contents.replace(
        'super.onCreate(null)',
        'enableEdgeToEdge()\n    super.onCreate(null)'
      );
    }

    cfg.modResults.contents = contents;
    return cfg;
  });

  return config;
}

module.exports = withAndroidPlayOptimizations;
