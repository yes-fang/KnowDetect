-- 六维题型标签体系 v2（题型标签体系-v2-20261112.md §3）
-- 说明：全部 IF NOT EXISTS，可重复执行；视图待 paperForm/printable 列落地后再建（文档 §7）
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS TaxonomyDimension (
  id TEXT PRIMARY KEY, key TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
  valueKind TEXT NOT NULL, subjectScope TEXT NOT NULL, cardinality TEXT NOT NULL,
  requirePrimary INTEGER NOT NULL DEFAULT 0, maxValues INTEGER DEFAULT 3,
  allowedOwnerTypes TEXT NOT NULL, sortOrder INTEGER DEFAULT 0,
  isActive INTEGER NOT NULL DEFAULT 1, note TEXT
);

CREATE TABLE IF NOT EXISTS TaxonomyValueSet (
  id TEXT PRIMARY KEY, version TEXT NOT NULL UNIQUE, publishedAt INTEGER NOT NULL,
  checksum TEXT NOT NULL, note TEXT
);

CREATE TABLE IF NOT EXISTS TaxonomyValue (
  id TEXT PRIMARY KEY,
  dimensionId TEXT NOT NULL REFERENCES TaxonomyDimension(id),
  code TEXT NOT NULL, name TEXT NOT NULL,
  aliasesJson TEXT NOT NULL DEFAULT '[]',
  refType TEXT, refId TEXT,
  subjectScope TEXT NOT NULL DEFAULT 'all', gradeScope TEXT,
  flagsJson TEXT NOT NULL DEFAULT '{}', metaJson TEXT NOT NULL DEFAULT '{}',
  sortOrder INTEGER DEFAULT 0, isActive INTEGER NOT NULL DEFAULT 1,
  valueSetVersion TEXT NOT NULL,
  createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_value_dim_code ON TaxonomyValue(dimensionId, code);
CREATE INDEX IF NOT EXISTS idx_value_scope ON TaxonomyValue(dimensionId, subjectScope, isActive);

CREATE TABLE IF NOT EXISTS QuestionTaxon (
  id TEXT PRIMARY KEY,
  ownerType TEXT NOT NULL, ownerId TEXT NOT NULL,
  dimensionId TEXT NOT NULL REFERENCES TaxonomyDimension(id),
  valueId TEXT NOT NULL REFERENCES TaxonomyValue(id),
  isPrimary INTEGER NOT NULL DEFAULT 0,
  confidence REAL NOT NULL DEFAULT 1.0,
  source TEXT NOT NULL, model TEXT,
  taggerVersion TEXT NOT NULL,
  evidence TEXT, note TEXT,
  createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_taxon ON QuestionTaxon(ownerType, ownerId, dimensionId, valueId);
-- 恰好一个主值的第一道闸（SQLite 部分索引；迁 MySQL 需改生成列+唯一索引）
CREATE UNIQUE INDEX IF NOT EXISTS ux_taxon_primary ON QuestionTaxon(ownerType, ownerId, dimensionId)
  WHERE isPrimary = 1;
CREATE INDEX IF NOT EXISTS idx_taxon_by_value ON QuestionTaxon(dimensionId, valueId, isPrimary, confidence);
CREATE INDEX IF NOT EXISTS idx_taxon_by_owner ON QuestionTaxon(ownerType, ownerId);

CREATE TABLE IF NOT EXISTS QuestionGroup (
  id TEXT PRIMARY KEY,
  ownerType TEXT NOT NULL, ownerId TEXT NOT NULL,
  groupType TEXT NOT NULL, sharedStem TEXT,
  subCount INTEGER NOT NULL DEFAULT 0, groupScore REAL, estMinutes REAL,
  sortOrder INTEGER DEFAULT 0,
  createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_group_owner ON QuestionGroup(ownerType, ownerId);

CREATE TABLE IF NOT EXISTS PaperTemplate (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, subjectKey TEXT NOT NULL, gradeSemester TEXT,
  totalScore REAL, estMinutesMax INTEGER,
  difficultyMixJson TEXT NOT NULL DEFAULT '{}', coverageRuleJson TEXT NOT NULL DEFAULT '{}',
  printOriented INTEGER NOT NULL DEFAULT 1, isActive INTEGER NOT NULL DEFAULT 1,
  createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS PaperSection (
  id TEXT PRIMARY KEY,
  templateId TEXT NOT NULL REFERENCES PaperTemplate(id) ON DELETE CASCADE,
  title TEXT NOT NULL, answerFormCode TEXT NOT NULL, requirePrimary INTEGER NOT NULL DEFAULT 1,
  questionCount INTEGER NOT NULL DEFAULT 1, scorePerQuestion REAL, scoreTotal REAL,
  difficultyMin INTEGER, difficultyMax INTEGER,
  examPointCodesJson TEXT NOT NULL DEFAULT '[]', mustPrintable INTEGER NOT NULL DEFAULT 1,
  sortOrder INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_section_template ON PaperSection(templateId, sortOrder);
