import { registerAs } from '@nestjs/config';

export default registerAs('storage', () => ({
  driver: process.env.STORAGE_DRIVER ?? (process.env.AZURE_STORAGE_CONNECTION_STRING ? 'azure-blob' : 'local'),
  localDir: process.env.STORAGE_LOCAL_DIR ?? './uploads',
  azure: {
    connectionString: process.env.AZURE_STORAGE_CONNECTION_STRING ?? '',
    container: process.env.AZURE_STORAGE_CONTAINER ?? 'vedora-files',
  },
}));
