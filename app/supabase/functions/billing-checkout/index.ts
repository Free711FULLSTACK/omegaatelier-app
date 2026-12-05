import {billing} from '../_shared/billing.ts'
Deno.serve(req=>billing(req,'checkout'))
