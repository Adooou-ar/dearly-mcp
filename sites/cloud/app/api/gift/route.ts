import {env} from "cloudflare:workers";
import {giftPage} from "../../../lib/gifts.mjs";
export const dynamic = "force-dynamic";
export async function GET(request:Request){return giftPage(request,env.DB)}
export async function POST(request:Request){return giftPage(request,env.DB)}
