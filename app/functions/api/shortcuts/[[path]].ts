import {shortcutApi,type ShortcutsEnv} from '../../../server/shortcuts/api'
export const onRequest=({request,env}:{request:Request;env:ShortcutsEnv})=>shortcutApi(request,env)
