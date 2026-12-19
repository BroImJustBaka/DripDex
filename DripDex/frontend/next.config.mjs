/** @type {import('next').NextConfig} */
const nextConfig = {
  swcMinify: false,
  webpack: (config, { isServer }) => {
    config.resolve.alias = {
      ...config.resolve.alias,
      'onnxruntime-node$': false,
      'sharp$': false,
    };

    if (!isServer && config.optimization && config.optimization.minimizer) {
      config.optimization.minimizer.forEach((minimizer) => {
        if (minimizer.constructor.name === 'TerserPlugin' || minimizer.options) {
          minimizer.options = minimizer.options || {};
          minimizer.options.exclude = [
            ...(Array.isArray(minimizer.options.exclude)
              ? minimizer.options.exclude
              : minimizer.options.exclude
              ? [minimizer.options.exclude]
              : []),
            /ort\..*\.mjs$/,
          ];
        }
      });
    }

    return config;
  },
};

export default nextConfig;
