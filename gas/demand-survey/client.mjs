// For the landing (or its same-origin server proxy). Never use mode:no-cors.
export async function submitDemandSurvey(endpoint, requestId, answers, transport = fetch) {
  const request = new URL(endpoint);
  request.searchParams.set('action', 'challenge');
  request.searchParams.set('request_id', requestId);
  const challengeResponse = await transport(request, {redirect:'follow', credentials:'omit', cache:'no-store'});
  if (!challengeResponse.ok) throw new Error('unavailable');
  const c = await challengeResponse.json();
  if (!c.ok || typeof c.challenge !== 'string' || c.difficulty !== 14 ||
      !Number.isFinite(c.expires_at) || c.expires_at <= Date.now()) throw new Error(c.code || 'invalid_challenge');
  const encoder = new TextEncoder();
  const limit = 1 << (16 - c.difficulty);
  let proof = -1;
  for (let first = 0; first < 1048576 && Date.now() < c.expires_at && proof < 0; first += 128) {
    const hashes = await Promise.all(Array.from({length:128}, (_,i) =>
      crypto.subtle.digest('SHA-256', encoder.encode(c.challenge+':'+(first+i)))));
    const match = hashes.findIndex(hash => new DataView(hash).getUint16(0) < limit);
    if (match >= 0) proof = first+match;
  }
  if (proof < 0) throw new Error('invalid_challenge');
  const response = await transport(endpoint, {
    method:'POST', redirect:'follow', credentials:'omit',
    headers:{'Content-Type':'text/plain;charset=utf-8'},
    body:JSON.stringify({schema:1,request_id:requestId,challenge:c.challenge,proof,website:answers.website ?? '',
      interests:answers.interests ?? [],schedule:answers.schedule ?? [],barriers:answers.barriers ?? [],comment:answers.comment ?? ''})
  });
  if (!response.ok) throw new Error('unavailable');
  const result = await response.json();
  if (result.ok !== true || result.request_id !== requestId || typeof result.duplicate !== 'boolean') throw new Error(result.code || 'unavailable');
  return result;
}
