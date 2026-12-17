import template from '../CHATGPT_IMPORT_PROMPT.md?raw'
import { localParts } from './domain'

export function foodPrompt(at = new Date()) {
  const {date,time} = localParts(at)
  return template.replaceAll('{{TAIPEI_DATE}}',date).replaceAll('{{TAIPEI_TIME}}',time)
}
