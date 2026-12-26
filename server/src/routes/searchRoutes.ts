import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { requireAuth } from "../middleware/requireAuth";
import { Meeting } from "../models/Meeting";
import { collector, parseSearch } from "../services/globalSearch";

export const searchRouter=Router();
// POST keeps private search terms out of URL logs.
searchRouter.post("/",requireAuth,rateLimit({
  windowMs:60000,limit:90,keyGenerator:(_req,res)=>String(res.locals.user.id),
  message:{message:"Please wait a minute before searching again."},
}),async(req,res)=>{
  res.set("Cache-Control","private, no-store");
  const opts=parseSearch(req.body);
  if(!opts){
    res.status(400).json({message:"Check the dates and enter up to 20 words or a quoted phrase (200 characters maximum)."});
    return;
  }
  const {from,to}=opts;
  const result=collector(opts);
  try {
    const cursor=Meeting.find({owner:res.locals.user.id,
      ...(from||to?{date:{...(from?{$gte:from}:{}),...(to?{$lte:to}:{})}}:{})})
      .select("title date attendees agenda transcript minutes recapText actions segments recordingRevision "+
        "transcriptRevision minutesRevision recapRevision minutesSourceTranscript recapSourceMinutes")
      .sort({date:-1,_id:-1}).lean().cursor({batchSize:12});
    try {
      for await(const doc of cursor){
        if(res.destroyed) break;
        result.visit(doc);
      }
    } finally {await cursor.close();}
    if(!res.destroyed) res.json(result.finish());
  } catch {
    if(!res.destroyed) res.status(503).json({message:"Search unavailable. Please retry."});
  }
});
