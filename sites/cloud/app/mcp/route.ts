import {env} from "cloudflare:workers";
import {handleMcp} from "../../lib/note-box.mjs";
export const dynamic = "force-dynamic";
export async function POST(request:Request) {return handleMcp(request,env.DB);}
export async function GET() {return new Response(null,{status:405,headers:{Allow:"POST"}});}
