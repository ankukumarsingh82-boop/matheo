import {
  MEMORY_SCHEMA_VERSIONS,
  type MemorySchemaKey,
} from '../../common/constants/memory-schema.constants';

export function versionedPayload<T extends Record<string, unknown>>(
  schemaKey: MemorySchemaKey,
  data: T,
): T & { schemaVersion: string } {
  return {
    schemaVersion: MEMORY_SCHEMA_VERSIONS[schemaKey],
    ...data,
  };
}

export function versionedMetadata<T extends Record<string, unknown>>(
  schemaKey: MemorySchemaKey,
  data: T,
): T & { schemaVersion: string } {
  return versionedPayload(schemaKey, data);
}
