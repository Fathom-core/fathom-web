// Account-level permissions for currently implemented agent tools/resources.
// Absent settings are on, so existing accounts retain their behavior.
export const resourceKeys = ['imageGeneration', 'imageAnalysis', 'documentAnalysis', 'memoryRecall', 'projectResources', 'skillsEnabled', 'artifactsEnabled']
export const resourcePermissions = preferences => Object.fromEntries(
  resourceKeys.map(key => [key, preferences?.[key] !== false])
)
