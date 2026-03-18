-- Migration: 001_initial_schema
-- Description: 创建全球供应链洞察与风险预警系统的核心表结构
-- Requirements: 9.1 (关系型数据库存储核心实体), 9.2 (全文检索支持)

-- 启用 pg_trgm 扩展（用于全文检索）
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 数据源配置表
CREATE TABLE data_source (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(100) NOT NULL,
    url TEXT NOT NULL,
    adapter_type VARCHAR(50) NOT NULL,
    category VARCHAR(50) NOT NULL,
    is_active BOOLEAN DEFAULT true,
    last_crawl_at TIMESTAMP,
    consecutive_failures INT DEFAULT 0,
    created_at TIMESTAMP DEFAULT NOW()
);

-- 原始数据表
CREATE TABLE raw_data (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_id UUID REFERENCES data_source(id),
    title VARCHAR(500),
    content TEXT,
    url TEXT,
    content_hash VARCHAR(64) NOT NULL,
    category VARCHAR(50) NOT NULL,
    metadata JSONB DEFAULT '{}',
    status VARCHAR(20) DEFAULT 'pending',
    crawled_at TIMESTAMP NOT NULL,
    created_at TIMESTAMP DEFAULT NOW()
);
CREATE UNIQUE INDEX idx_raw_data_hash ON raw_data(content_hash);
CREATE INDEX idx_raw_data_status ON raw_data(status);

-- 情报简报表
CREATE TABLE intelligence (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    raw_data_id UUID REFERENCES raw_data(id),
    title VARCHAR(500) NOT NULL,
    facts TEXT NOT NULL,
    judgment TEXT NOT NULL,
    basis TEXT NOT NULL,
    recommendation TEXT NOT NULL,
    source_url TEXT NOT NULL,
    risk_level VARCHAR(20) NOT NULL CHECK (risk_level IN ('critical', 'attention', 'info')),
    category VARCHAR(50) NOT NULL,
    created_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX idx_intelligence_risk ON intelligence(risk_level);
CREATE INDEX idx_intelligence_created ON intelligence(created_at);

-- 全文检索索引 (Requirement 9.2)
CREATE INDEX idx_intelligence_fulltext ON intelligence 
    USING gin(to_tsvector('simple', title || ' ' || facts || ' ' || judgment));

-- 情报标签表
CREATE TABLE intelligence_tag (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    intelligence_id UUID REFERENCES intelligence(id),
    tag VARCHAR(100) NOT NULL
);

-- 供应商表
CREATE TABLE supplier (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(200) NOT NULL,
    qichacha_id VARCHAR(100),
    country VARCHAR(50),
    category VARCHAR(50),
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMP DEFAULT NOW()
);

-- 供应商风险表
CREATE TABLE supplier_risk (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    supplier_id UUID REFERENCES supplier(id),
    risk_type VARCHAR(50) NOT NULL,
    description TEXT,
    severity VARCHAR(20),
    source VARCHAR(200),
    event_date TIMESTAMP,
    created_at TIMESTAMP DEFAULT NOW()
);

-- 物料表
CREATE TABLE material (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(200) NOT NULL,
    category VARCHAR(50),
    unit VARCHAR(20),
    created_at TIMESTAMP DEFAULT NOW()
);

-- 供应商-物料关联表
CREATE TABLE supplier_material (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    supplier_id UUID REFERENCES supplier(id),
    material_id UUID REFERENCES material(id),
    UNIQUE(supplier_id, material_id)
);

-- 推送记录表
CREATE TABLE push_record (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    pushed_at TIMESTAMP NOT NULL,
    status VARCHAR(20) NOT NULL,
    message_summary TEXT,
    retry_count INT DEFAULT 0,
    created_at TIMESTAMP DEFAULT NOW()
);

-- 推送记录-情报关联表
CREATE TABLE push_record_item (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    push_record_id UUID REFERENCES push_record(id),
    intelligence_id UUID REFERENCES intelligence(id)
);

-- 关键词库
CREATE TABLE keyword_library (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(100) NOT NULL,
    description TEXT,
    created_at TIMESTAMP DEFAULT NOW()
);

-- 关键词条目
CREATE TABLE keyword_entry (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    library_id UUID REFERENCES keyword_library(id),
    keyword VARCHAR(200) NOT NULL,
    category VARCHAR(50)
);
