import { registerAs } from '@nestjs/config';

const defaultStorageDriver = () => {
  if (process.env.STORAGE_DRIVER) return process.env.STORAGE_DRIVER;
  if (process.env.AZURE_STORAGE_CONNECTION_STRING) return 'azure-blob';
  return process.env.NODE_ENV === 'production' ? 'azure-blob' : 'local';
};

export default registerAs('storage', () => ({
  driver: defaultStorageDriver(),
  localDir: process.env.STORAGE_LOCAL_DIR ?? './uploads',
  azure: {
    connectionString: process.env.AZURE_STORAGE_CONNECTION_STRING ?? '',
    container: process.env.AZURE_STORAGE_CONTAINER ?? 'vedora-files',
  },
}));
