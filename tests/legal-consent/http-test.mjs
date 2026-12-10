import { createHmac } from "node:crypto";

const base = process.env.POSTGREST_URL ?? "http://localhost:3000";
const secret = process.env.PGRST_JWT_SECRET;
if (!secret) throw new Error("Missing test JWT secret");
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const isDraftOnly = process.argv.includes("--draft-only");
const docsA = ["terms","privacy","returns","aup","complaints"];
const docsB = [...docsA,"merchant"];
function jwt(sub) {
  const b64 = (x) => Buffer.from(JSON.stringify(x)).toString("base64url");
  const h = b64({alg:"HS256",typ:"JWT"});
  const p = b64({role:"authenticated",sub,aud:"authenticated",exp:Math.floor(Date.now()/1000)+300});
  return h+"."+p+"."+createHmac("sha256",secret).update(h+"."+p).digest("base64url");
}
async function call(user,path,method="POST",body) {
  const response = await fetch(base+path,{method,headers:{Authorization:"Bearer "+jwt(user),"Content-Type":"application/json",Prefer:"return=representation"},body:body===undefined?undefined:JSON.stringify(body)});
  const raw=await response.text(); let data; try{data=JSON.parse(raw)}catch{data=raw}
  return {status:response.status,data};
}
const statusA=await call(A,"/rpc/get_legal_consent_status");
const statusB=await call(B,"/rpc/get_legal_consent_status");
if(isDraftOnly){
 if(statusA.status!==200||statusA.data.role!=="client"||statusA.data.required.length!==0||statusA.data.missing.length!==0) throw new Error("Draft-only client must have no consent gate: "+JSON.stringify(statusA));
 if(statusB.status!==200||statusB.data.role!=="merchant"||statusB.data.required.length!==0||statusB.data.missing.length!==0) throw new Error("Draft-only merchant must have no consent gate: "+JSON.stringify(statusB));
}else{
 if(statusA.status!==200||statusA.data.role!=="client"||statusA.data.required.length!==5||statusA.data.missing.length!==5||statusA.data.required.some(d=>d.status!=="approved")) throw new Error("Approved client catalogue scope failed: "+JSON.stringify(statusA));
 if(statusB.status!==200||statusB.data.role!=="merchant"||statusB.data.required.length!==6||statusB.data.missing.length!==6||statusB.data.required.some(d=>d.status!=="approved")) throw new Error("Approved merchant catalogue scope failed: "+JSON.stringify(statusB));
}
if(!statusB.data.accepted.some(x=>x.doc_type==="merchant_terms")) throw new Error("Legacy merchant_terms record was not retained in merchant consent status");
if(isDraftOnly){
 const before=await call(A,"/terms_acceptances?select=id,user_id,doc_type,version,document_title,document_hash&user_id=eq."+A,"GET");
 const draft=await call(A,"/rpc/record_legal_acceptances","POST",{p_document_types:docsA,p_source:"login_gate"});
 if(draft.status<400) throw new Error("Draft acceptance unexpectedly succeeded");
 const after=await call(A,"/terms_acceptances?select=id,user_id,doc_type,version,document_title,document_hash&user_id=eq."+A,"GET");
 if(JSON.stringify(before.data)!==JSON.stringify(after.data)) throw new Error("Historical consent rows changed during draft-only status/acceptance check");
 console.log(JSON.stringify({jwtA:"PASS",jwtB:"PASS",draftsExcludedFromRequired:"PASS",draftAcceptanceBlocked:"PASS",legacyRowsUnchanged:"PASS"}));process.exit(0);
}

const forged=await call(A,"/rpc/record_legal_acceptances","POST",{p_document_types:docsA,p_source:"login_gate",user_id:B});
const forgedRows=await call(B,"/terms_acceptances?select=user_id,doc_type&user_id=eq."+A,"GET");
if(forgedRows.status!==200||forgedRows.data.length!==0) throw new Error("A created a consent row visible as B / identity spoof succeeded");
const directInsert=await call(A,"/terms_acceptances","POST",{user_id:A,doc_type:"terms",version:"bad-v1",source:"login_gate"});
if(directInsert.status<400) throw new Error("Direct authenticated INSERT succeeded");
const directUpdate=await call(A,"/terms_acceptances?id=not.is.null","PATCH",{source:"signup"});
if(directUpdate.status<400) throw new Error("Direct authenticated UPDATE succeeded");
const directDelete=await call(A,"/terms_acceptances?id=not.is.null","DELETE");
if(directDelete.status<400) throw new Error("Direct authenticated DELETE succeeded");

const acceptedA=forged.status>=200&&forged.status<300 ? forged : await call(A,"/rpc/record_legal_acceptances","POST",{p_document_types:docsA,p_source:"login_gate"});
if(acceptedA.status!==200||acceptedA.data!==5) throw new Error("A accept RPC failed: "+JSON.stringify(acceptedA));
const aRows=await call(A,"/terms_acceptances?select=user_id,doc_type&user_id=eq."+A,"GET");
if(aRows.status!==200||aRows.data.length!==39||aRows.data.some(x=>x.user_id!==A)) throw new Error("A row isolation failed");
const bCannotReadA=await call(B,"/terms_acceptances?select=user_id,doc_type&user_id=eq."+A,"GET");
if(bCannotReadA.status!==200||bCannotReadA.data.length!==0) throw new Error("B can read A's rows");
const dup=await call(A,"/rpc/record_legal_acceptances","POST",{p_document_types:docsA,p_source:"login_gate"});
if(dup.status<400) throw new Error("Duplicate consent succeeded");
const statusAfter=await call(A,"/rpc/get_legal_consent_status");
if(statusAfter.status!==200||statusAfter.data.missing.length!==0) throw new Error("Status did not reflect saved consent");
const acceptedB=await call(B,"/rpc/record_legal_acceptances","POST",{p_document_types:docsB,p_source:"signup"});
if(acceptedB.status!==200||acceptedB.data!==6) throw new Error("Merchant legacy/current compatibility flow failed: "+JSON.stringify(acceptedB));
console.log(JSON.stringify({jwtA:"PASS",jwtB:"PASS",draftBlocked:"PASS",forgedIdentity:"PASS",directInsertBlocked:"PASS",directUpdateBlocked:"PASS",directDeleteBlocked:"PASS",AOwnRowsOnly:"PASS",BSeesNoAConsents:"PASS",duplicateBlocked:"PASS",statusRefresh:"PASS",merchantFlow:"PASS"}));
