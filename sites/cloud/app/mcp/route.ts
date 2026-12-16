import {env} from "cloudflare:workers";
import {handleMcp} from "../../lib/note-box.mjs";
import {media} from "../../lib/chat-media.mjs";
export const dynamic = "force-dynamic";
export async function POST(request:Request) {return handleMcp(request,env.DB,Date.now,media);}
export async function GET() {return new Response(null,{status:405,headers:{Allow:"POST"}});}
