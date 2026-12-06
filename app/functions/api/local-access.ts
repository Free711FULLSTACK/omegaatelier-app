import { localAccess } from '../../server/localAccess'
export const onRequest = ({request, env}: {request:Request; env:Parameters<typeof localAccess>[1]}) => localAccess(request, env)
