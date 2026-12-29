import { serve } from './service.ts'
import { render } from './render.ts'
serve('/v1/documents', render)
