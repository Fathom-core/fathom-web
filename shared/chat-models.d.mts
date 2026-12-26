type Model = { id: string; category?: string; name?: string; capabilities: string[] }
export function canChat(model: Model, provider: string): boolean
export function visionSupport(model: Model, provider: string): 'yes' | 'no' | 'unknown'
export function chooseDefault<T extends Model>(models: T[], preferred: string, favorites?: string[]): string
