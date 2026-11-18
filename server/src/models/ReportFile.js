import mongoose from 'mongoose';

// Report PDFs (CIBIL), stored because the bureau's download link expires. Kept apart from Verification so lists stay light.
const reportFileSchema = new mongoose.Schema(
  {
    verificationId: { type: mongoose.Schema.Types.ObjectId, required: true, unique: true },
    owner: { type: String, required: true, index: true },
    filename: { type: String, required: true },
    contentType: { type: String, default: 'application/pdf' },
    data: { type: Buffer, required: true },
  },
  { timestamps: true },
);

export default mongoose.model('ReportFile', reportFileSchema);
