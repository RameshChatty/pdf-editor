# PDF Utility Platform - Architecture & Implementation Specification

**Version:** 1.0  
**Project Type:** Open-Source Document Utility Platform  
**Target Stack:** React + Spring Boot + Apache PDFBox + H2  
**Deployment:** Docker (Self-hosted)

---

# 1. Project Overview

## Objective

Build a modern, open-source Document Utility Platform similar to a lightweight Adobe Acrobat solution capable of:

- Uploading PDFs
- Viewing PDFs
- Annotating PDFs
- Adding signatures
- Adding images
- Highlighting text
- Drawing shapes
- Exporting updated PDFs
- Merging PDFs
- Splitting PDFs
- Versioning documents
- Maintaining high-quality PDF output

---

# 2. Technology Stack

## Frontend

```text
React 18
TypeScript
Vite
Material UI
PDF.js
Konva.js
React Query
Zustand
Axios
React Router
react-signature-canvas
```

## Backend

```text
Java 21
Spring Boot 3.x
Spring Security
Spring Data JPA
Validation
Lombok
MapStruct
Apache PDFBox
OpenPDF
JWT Authentication
```

## Database

```text
H2 Database (File Mode)
```

Connection:

```properties
spring.datasource.url=jdbc:h2:file:./data/pdfutility
```

## Storage

```text
Local File System
```

Future-ready for:

```text
MinIO
AWS S3
Azure Blob Storage
```

---

# 3. Core Features

## Document Management

- Upload single PDF
- Upload multiple PDFs
- Download PDFs
- Delete PDFs
- Version control
- Metadata management

## PDF Viewer

- Multi-page rendering
- Search
- Zoom
- Navigation
- Thumbnails
- Smooth scrolling
- Rotation

## Annotations

- Highlight text
- Rectangle
- Circle
- Arrow
- Line
- Free draw
- Add text
- Add image
- Signature support

## PDF Operations

- Merge PDFs
- Split PDFs
- Delete pages
- Re-order pages
- Rotate pages
- Export annotated PDF

---

# 4. Architecture

```text
React UI
   |
REST API
   |
Spring Boot
   |
+----------------+
| H2 Database    |
| Local Storage  |
+----------------+
```

---

# 5. Database Schema

## USERS

```sql
CREATE TABLE USERS (
 ID BIGINT AUTO_INCREMENT PRIMARY KEY,
 USERNAME VARCHAR(150) UNIQUE,
 PASSWORD VARCHAR(500),
 EMAIL VARCHAR(250),
 ROLE VARCHAR(50),
 CREATED_AT TIMESTAMP
);
```

## DOCUMENTS

```sql
CREATE TABLE DOCUMENTS (
 ID BIGINT AUTO_INCREMENT PRIMARY KEY,
 NAME VARCHAR(500),
 ORIGINAL_FILE_NAME VARCHAR(500),
 CURRENT_VERSION_ID BIGINT,
 TOTAL_PAGES INT,
 FILE_SIZE BIGINT,
 STATUS VARCHAR(50),
 CREATED_BY BIGINT,
 CREATED_AT TIMESTAMP,
 UPDATED_AT TIMESTAMP
);
```

## DOCUMENT_VERSIONS

```sql
CREATE TABLE DOCUMENT_VERSIONS (
 ID BIGINT AUTO_INCREMENT PRIMARY KEY,
 DOCUMENT_ID BIGINT,
 VERSION_NUMBER INT,
 STORAGE_PATH VARCHAR(1000),
 CREATED_AT TIMESTAMP
);
```

## ANNOTATIONS

```sql
CREATE TABLE ANNOTATIONS (
 ID BIGINT AUTO_INCREMENT PRIMARY KEY,
 DOCUMENT_ID BIGINT,
 PAGE_NUMBER INT,
 TYPE VARCHAR(100),
 DATA CLOB,
 CREATED_AT TIMESTAMP,
 UPDATED_AT TIMESTAMP
);
```

## AUDIT_LOG

```sql
CREATE TABLE AUDIT_LOG (
 ID BIGINT AUTO_INCREMENT PRIMARY KEY,
 DOCUMENT_ID BIGINT,
 USER_ID BIGINT,
 ACTION VARCHAR(200),
 DETAILS CLOB,
 CREATED_AT TIMESTAMP
);
```

---

# 6. Storage Abstraction

```java
public interface StorageService {
    String save(File file);
    InputStream load(String path);
    void delete(String path);
}
```

Implement now:

```text
LocalStorageService
```

---

# 7. APIs

## Documents

```http
POST   /api/documents/upload
GET    /api/documents
GET    /api/documents/{id}
DELETE /api/documents/{id}
GET    /api/documents/{id}/download
```

## Annotations

```http
POST   /api/documents/{id}/annotations
GET    /api/documents/{id}/annotations
PUT    /api/documents/{id}/annotations/{annotationId}
DELETE /api/documents/{id}/annotations/{annotationId}
```

## PDF Operations

```http
POST /api/pdf/merge
POST /api/pdf/split
POST /api/pdf/rotate
POST /api/pdf/export
```

---

# 8. Performance Requirements

Support:

```text
100 MB PDFs
1000+ pages
500+ annotations
```

Use:

- Lazy loading
- Virtual scrolling
- Page caching
- Async processing

---

# 9. Security

- JWT Authentication
- Refresh Tokens
- Role Based Access
- BCrypt Password Encryption

Roles:

```text
ADMIN
USER
```

---

# 10. Future Enhancements

- Email Delivery
- OCR
- MinIO
- S3
- Azure Blob Storage
- Workflow Approvals
- Digital Signatures
- PostgreSQL Migration

---

# Final Recommendation

Use:

```text
React + TypeScript + PDF.js + Konva.js
Spring Boot 3 + Java 21
Apache PDFBox
H2 Database (File Mode)
Local Storage
Docker Compose
```
