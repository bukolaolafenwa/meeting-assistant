import { Schema, model } from "mongoose";

const sessionSchema = new Schema(
  {
    sessionVersion: { type: Number, default: 0 },
    device: { type: String, maxlength: 80 },
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    tokenHash: {
      type: String,
      required: true,
      unique: true,
    },

    expiresAt: {
      type: Date,
      required: true,
      expires: 0,
    },
  },
  { timestamps: true },
);

export const Session = model("Session", sessionSchema);