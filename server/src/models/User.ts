import { Schema, model } from "mongoose";

const userSchema = new Schema(
  {
    privacyRevision: {type:Number,default:0},
    blockDirectShares: {type:Boolean,default:false},
    blockWorkspaceAdds: {type:Boolean,default:false},
    factorSecret: {type:String,select:false},
    factorStep: {type:Number,select:false},
    factorTries: {type:Number,select:false},
    factorUntil: {type:Date,select:false},
    backupHashes: {type:[String],default:undefined,select:false},
    knownBrowsers: {type:[String],default:undefined,select:false},
    securityEvents: {type:[new Schema({at:Date,event:String,device:String,network:String},{_id:false})],
      default:undefined,select:false},
    jobTitle: { type: String, maxlength: 100, default: "" },
    organisation: { type: String, maxlength: 120, default: "" },
    bio: { type: String, maxlength: 400, default: "" },
    shareAvatar: { type: Boolean, default: false },
    avatar: { type: String, select: false },
    profileRevision: { type: Number, default: 0 },
    sessionVersion: { type: Number, default: 0, select: false },
    recoveryHash: { type: String, select: false },
    recoveryUntil: { type: Date, select: false },
    recoverySent: { type: Date, select: false },
    calendarRevision: { type: Number, default: 0 },

    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },

    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      unique: true,
      maxlength: 254,
    },

    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
  },
  {
    timestamps: true,
  },
);

export const User = model("User", userSchema);