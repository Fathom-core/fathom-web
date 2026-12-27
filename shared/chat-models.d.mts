type Model = { id: string; category?: string; name?: string; capabilities: string[]; focus?: string[]; available?: boolean }
type Support = 'yes' | 'no' | 'unknown'
export type ModelProfile = { operations: { generate: boolean; edit: boolean }; available: boolean; vision: Support; imageGeneration: Support; focus: string[]; specialtiesReported: boolean }
export function canChat(model: Model, provider: string): boolean
export function visionSupport(model: Model, provider: string): Support
export function imageGenerationSupport(model: Model): Support
export function focusFromMetadata(...values: unknown[]): string[]
export function describeModel(model: Model, provider: string): ModelProfile
export function chooseDefault<T extends Model>(models: T[], preferred: string, favorites?: string[]): string
export function toolSupport(model: Model, provider: string): Support
