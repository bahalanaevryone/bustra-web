import { insightModelErrors } from '../../supabase/functions/_shared/terminal-insights.ts'
const file = Deno.args.find((arg) => !arg.startsWith('--'))
if (!file) throw new Error('Provide terminal-models.json, optionally --activate.')
const bundle = JSON.parse(await Deno.readTextFile(file))
if (!Array.isArray(bundle.models) || !bundle.models.some((m: any) => m.eligible))
  throw new Error('No eligible evaluated model. Do not activate untrained forecasts.')
for (const model of bundle.models.filter((m: any) => m.eligible)) {
  const errors = insightModelErrors(model)
  if (errors.length) throw new Error(errors.join(' '))
}
if (Deno.args.includes('--activate'))
  await Deno.writeTextFile(
    new URL('../../supabase/functions/terminal-insights/models.json', import.meta.url),
    JSON.stringify(bundle, null, 2) + '\n',
  )
console.log(
  JSON.stringify({
    status: Deno.args.includes('--activate') ? 'bundled' : 'validated',
    next: 'Deploy terminal-insights after reviewing the independent chronological test results.',
  }),
)
