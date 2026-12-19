import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 try{
  const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,secret=Deno.env.get("FLW_SECRET_KEY");
  const auth=req.headers.get("Authorization")||"";
  if(!auth.startsWith("Bearer "))return json({error:"Ingia kwanza."},401);
  const userClient=createClient(url,anon,{global:{headers:{Authorization:auth}}});
  const {data:{user},error:authError}=await userClient.auth.getUser();
  if(authError||!user)return json({error:"Session imeisha. Ingia tena."},401);
  const {tx_ref,transaction_id}=await req.json();
  if(typeof tx_ref!=="string"||!transaction_id)return json({error:"Reference au transaction ID haipo."},400);
  const admin=createClient(url,service);
  const {data:payment}=await admin.from("subscription_payments").select("store_id,amount,currency,status").eq("tx_ref",tx_ref).maybeSingle();
  if(!payment)return json({error:"Malipo hayajapatikana."},404);
  const {data:store}=await admin.from("stores").select("id").eq("id",payment.store_id).eq("owner_id",user.id).maybeSingle();
  if(!store)return json({error:"Huna ruhusa ya kuona malipo haya."},403);

  // Verification cannot be used to bypass the Super Admin approval gate.
  const [{data:access,error:accessError},{data:subscription,error:subscriptionError}]=await Promise.all([
   admin.from("amwemari_account_access").select("status").eq("user_id",user.id).maybeSingle(),
   admin.from("store_subscriptions").select("status,ends_at").eq("store_id",payment.store_id).maybeSingle()
  ]);
  if(accessError)throw accessError;
  if(subscriptionError)throw subscriptionError;
  const activeSubscription=subscription?.status==="active"&&(!subscription.ends_at||new Date(subscription.ends_at)>new Date());
  const previouslyApproved=access?.status==="trial"||access?.status==="expired";
  if(!activeSubscription&&!previouslyApproved){
   return json({error:"Akaunti bado inasubiri idhini ya Super Admin."},403);
  }
  if(payment.status==="successful")return json({status:"successful",already_processed:true});
  if(!secret)return json({error:"Huduma ya malipo haijasanidiwa."},503);
  const response=await fetch("https://api.flutterwave.com/v3/transactions/"+encodeURIComponent(String(transaction_id))+"/verify",{headers:{Authorization:"Bearer "+secret}});
  const result=await response.json(),tx=result?.data;
  if(!response.ok||result.status!=="success"||tx?.status!=="successful"||tx?.tx_ref!==tx_ref||tx?.currency!==payment.currency||Number(tx?.amount)<Number(payment.amount)){
   return json({status:"pending_or_failed",verified:false});
  }
  const {data:activated,error:activateError}=await admin.rpc("activate_subscription_payment",{
   p_tx_ref:tx_ref,p_transaction_id:String(transaction_id),p_paid_at:tx.created_at||new Date().toISOString()
  });
  if(activateError)throw activateError;
  return json(activated||{status:"successful"});
 }catch(e){console.error("verify-subscription-payment",e);return json({error:e instanceof Error?e.message:"Hitilafu ya ndani."},500)}
});