import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return new Response("Method not allowed",{status:405});
 try{
  const secretHash=Deno.env.get("FLW_SECRET_HASH"),signature=req.headers.get("verif-hash");
  if(!secretHash||!signature||signature!==secretHash)return new Response("Unauthorized",{status:401});
  const body=await req.json(),tx=body?.data;
  if(!tx?.id||!tx?.tx_ref)return new Response("Ignored",{status:200});
  const admin=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const {data:payment}=await admin.from("subscription_payments").select("amount,currency,status").eq("tx_ref",tx.tx_ref).maybeSingle();
  if(!payment||payment.status==="successful")return new Response("OK",{status:200});
  const secret=Deno.env.get("FLW_SECRET_KEY");if(!secret)return new Response("Payment secret missing",{status:500});
  const response=await fetch("https://api.flutterwave.com/v3/transactions/"+encodeURIComponent(String(tx.id))+"/verify",{headers:{Authorization:"Bearer "+secret}});
  const result=await response.json(),v=result?.data;
  if(response.ok&&result.status==="success"&&v?.status==="successful"&&v?.tx_ref===tx.tx_ref&&v?.currency===payment.currency&&Number(v?.amount)>=Number(payment.amount)){
   const {error}=await admin.rpc("activate_subscription_payment",{p_tx_ref:tx.tx_ref,p_transaction_id:String(tx.id),p_paid_at:v.created_at||new Date().toISOString()});
   if(error)throw error;
  }
  return new Response("OK",{status:200});
 }catch(e){console.error("flutterwave-webhook",e);return new Response("Webhook processing failed",{status:500})}
});