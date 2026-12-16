import {env} from "cloudflare:workers";
import {handleStatus} from "../../../lib/note-box.mjs";
export const dynamic = "force-dynamic";
export async function GET(request:Request) {return handleStatus(request,env.DB);}
