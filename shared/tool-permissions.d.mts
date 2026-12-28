export type ResourceKey = 'imageGeneration' | 'imageAnalysis' | 'documentAnalysis' | 'memoryRecall' | 'projectResources' | 'skillsEnabled' | 'artifactsEnabled'
export const resourceKeys: readonly ResourceKey[]
export function resourcePermissions(preferences?: Partial<Record<ResourceKey, boolean>> | null): Record<ResourceKey, boolean>
