'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');

const UPLOAD_ROOT = path.resolve(__dirname, '..', '..', 'uploads');
const DOC_UPLOAD_DIR = path.join(UPLOAD_ROOT, 'DocumentUpload');
const EMP_PHOTO_DIR = path.join(UPLOAD_ROOT, 'EmployeePhoto');

const LEGACY_PUBLISHED_ROOT = process.env.LEGACY_PUBLISHED_ROOT
  ? path.resolve(process.env.LEGACY_PUBLISHED_ROOT)
  : path.resolve(__dirname, '..', '..', '..', '..', 'old_published');
const LEGACY_DOC_DIR = path.join(LEGACY_PUBLISHED_ROOT, 'DocumentUpload');
const LEGACY_EMP_DIR = path.join(LEGACY_PUBLISHED_ROOT, 'EmployeePhoto');

fs.mkdirSync(DOC_UPLOAD_DIR, { recursive: true });
fs.mkdirSync(EMP_PHOTO_DIR, { recursive: true });

function makeStorage(destDir) {
  return multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, destDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '') || '.bin';
      const rand = crypto.randomBytes(6).toString('hex');
      cb(null, `${Date.now()}_${rand}${ext}`);
    },
  });
}

const uploadDoc = multer({
  storage: makeStorage(DOC_UPLOAD_DIR),
  limits: { fileSize: 15 * 1024 * 1024 },
});

const uploadEmployeePhoto = multer({
  storage: makeStorage(EMP_PHOTO_DIR),
  limits: { fileSize: 10 * 1024 * 1024 },
});

const uploadMemory = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

function registerStaticUploadFallbacks(app) {
  app.use('/DocumentUpload', (req, res, next) => {
    const cleanRel = path.normalize(req.path).replace(/^[/\\]+/, '');
    if (cleanRel.includes('..')) return res.status(400).end();
    const newPath = path.join(DOC_UPLOAD_DIR, cleanRel);
    if (fs.existsSync(newPath) && fs.statSync(newPath).isFile()) {
      return res.sendFile(newPath);
    }
    const oldPath = path.join(LEGACY_DOC_DIR, cleanRel);
    if (fs.existsSync(oldPath) && fs.statSync(oldPath).isFile()) {
      return res.sendFile(oldPath);
    }
    return res.status(404).end();
  });

  app.use('/EmployeePhoto', (req, res, next) => {
    const cleanRel = path.normalize(req.path).replace(/^[/\\]+/, '');
    if (cleanRel.includes('..')) return res.status(400).end();
    const newPath = path.join(EMP_PHOTO_DIR, cleanRel);
    if (fs.existsSync(newPath) && fs.statSync(newPath).isFile()) {
      return res.sendFile(newPath);
    }
    const oldPath = path.join(LEGACY_EMP_DIR, cleanRel);
    if (fs.existsSync(oldPath) && fs.statSync(oldPath).isFile()) {
      return res.sendFile(oldPath);
    }
    const avatarFallback = path.resolve(__dirname, '..', '..', '..', 'frontend', 'public', 'assets', 'images', 'avatar-1-small.png');
    if (cleanRel.toLowerCase().includes('defimage') && fs.existsSync(avatarFallback)) {
      return res.sendFile(avatarFallback);
    }
    return res.status(404).end();
  });
}

module.exports = {
  DOC_UPLOAD_DIR,
  EMP_PHOTO_DIR,
  uploadDoc,
  uploadEmployeePhoto,
  uploadMemory,
  registerStaticUploadFallbacks,
};
