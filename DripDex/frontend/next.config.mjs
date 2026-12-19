/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    serverComponentsExternalPackages: [
      "@imgly/background-removal",
      "onnxruntime-node",
      "onnxruntime-web",
    ],
  },
  webpack: (config, { isServer }) => {
    // Evita que webpack/Terser intente empaquetar el binario de Node en el cliente
    if (!isServer) {
      config.resolve.alias = {
        ...config.resolve.alias,
        "onnxruntime-node$": false,
      };
    }

    // Permite que los .mjs de onnxruntime-web se traten como módulos ES válidos
    config.module.rules.push({
      test: /\.mjs$/,
      include: /node_modules/,
      type: "javascript/auto",
    });

    // Evita que Terser/SWC truene al intentar minificar los archivos ort*.mjs
    config.optimization.minimizer?.forEach((minimizer) => {
      if (minimizer.options) {
        minimizer.options.exclude = /ort\..*\.mjs$/;
      }
    });

    return config;
  },
};

export default nextConfig;
