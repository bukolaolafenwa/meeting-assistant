import { Schema, model } from "mongoose";

const meetingSchema = new Schema(
  {
    owner: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },

    date: {
      type: String,
      required: true,
    },

    attendees: {
      type: String,
      default: "",
      maxlength: 5000,
    },

    agenda: {
      type: String,
      default: "",
      maxlength: 10000,
    },
  },
  { timestamps: true },
);

export const Meeting = model("Meeting", meetingSchema);