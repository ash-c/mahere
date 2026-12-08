import { createSystem, defaultConfig, defineConfig } from '@chakra-ui/react';

const config = defineConfig({
  theme: {
    tokens: {
      colors: {
        brand: {
          50: { value: '#ebf5f7' },
          100: { value: '#d7ebef' },
          200: { value: '#b9dde4' },
          300: { value: '#91c9d4' },
          400: { value: '#54acbc' },
          500: { value: '#04859d' },
          600: { value: '#04788d' },
          700: { value: '#036476' },
          800: { value: '#035666' },
          900: { value: '#02434f' },
          950: { value: '#02353f' },
        },
      },
    },
  },
});

export const system = createSystem(defaultConfig, config);
