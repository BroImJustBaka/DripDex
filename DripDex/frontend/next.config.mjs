/** @type {import('next').NextConfig} */

// @imgly/background-removal emite los .mjs de onnxruntime como archivos estáticos
// ya minificados. SWC no sabe leer su import.meta, así que se marcan como listos
// para que no intente minificarlos otra vez (antes esto obligaba a swcMinify: false).
class SkipOnnxMinify {
  apply(compiler) {
    compiler.hooks.compilation.tap('SkipOnnxMinify', (compilation) => {
      compilation.hooks.processAssets.tap(
        {
          name: 'SkipOnnxMinify',
          stage: compiler.webpack.Compilation.PROCESS_ASSETS_STAGE_OPTIMIZE_SIZE - 1,
        },
        (assets) => {
          for (const name of Object.keys(assets)) {
            if (/ort\..*\.mjs$/.test(name)) {
              compilation.updateAsset(name, (source) => source, { minimized: true });
            }
          }
        }
      );
    });
  }
}

const nextConfig = {
  webpack: (config) => {
    config.resolve.alias = {
      ...config.resolve.alias,
      'onnxruntime-node$': false,
      'sharp$': false,
    };
    config.plugins.push(new SkipOnnxMinify());
    return config;
  },
};

export default nextConfig;
