# เอกสารออกแบบระบบ: ระบบตารางเรียนและแจ้งเตือน

> ฉบับวันที่ 7 ตุลาคม 2569 · ตรงกับโค้ดบน branch `main`
> ประกอบด้วย: สรุประบบ · ฐานข้อมูล · Use Case · Sitemap · User Flow · Activity Diagram
> แผนภาพ **UML** (Use Case, User Flow, Activity) เขียนด้วยโค้ด [PlantUML](https://plantuml.com) — แต่ละรูปกด "โค้ด PlantUML" เพื่อดูโค้ด · วิธีแก้และสร้างรูปใหม่ดู[ภาคผนวก](#ภาคผนวก-แก้และสร้างรูป-uml-ใหม่)
> แผนภาพสถาปัตยกรรม, ER และ Sitemap เขียนด้วย [Mermaid](https://mermaid.js.org) (GitHub แสดงเป็นรูปให้เอง)

---

## สารบัญ

1. [สรุประบบ](#1-สรุประบบ)
2. [ผู้ใช้และสิทธิ์](#2-ผู้ใช้และสิทธิ์)
3. [ความสามารถของระบบ](#3-ความสามารถของระบบ)
4. [สถาปัตยกรรมและเทคโนโลยี](#4-สถาปัตยกรรมและเทคโนโลยี)
5. [ฐานข้อมูล (ER Diagram)](#5-ฐานข้อมูล-er-diagram)
6. [Use Case Diagram](#6-use-case-diagram)
7. [Sitemap](#7-sitemap)
8. [User Flow](#8-user-flow)
9. [Activity Diagram](#9-activity-diagram)
10. [ความปลอดภัย](#10-ความปลอดภัย)
11. [ข้อจำกัดและงานต่อไป](#11-ข้อจำกัดและงานต่อไป)
- [ภาคผนวก: แก้และสร้างรูป UML ใหม่](#ภาคผนวก-แก้และสร้างรูป-uml-ใหม่)

---

## 1. สรุประบบ

**ปัญหา:** เมื่ออาจารย์งดเรียน ย้ายไปสอนชดเชย หรือนัดสอบนอกเวลา นักศึกษามักรู้ช้าหรือไม่รู้ และการหาเวลา/ห้องใหม่ที่ไม่ชนกับวิชาอื่นของนักศึกษาทุกคนทำได้ยาก

**แนวทางของระบบ:** เว็บแอปที่รวมตารางเรียน ตารางสอน และห้องเรียนไว้ที่เดียว ทุกครั้งที่ตารางเปลี่ยน ระบบจะ

1. **ตรวจการชนให้อัตโนมัติ** — เวลาของอาจารย์ (รวมผู้สอนร่วม), ตารางของนักศึกษาทุกคนในวิชา และห้องเรียน
2. **แจ้งเตือนทันที** — อีเมล (ส่งจริงผ่าน Gmail), SMS (จำลอง) และกล่องแจ้งเตือนในระบบ
3. **แสดงตารางที่เปลี่ยนแล้ว** — ตารางรายสัปดาห์ติดป้าย "งดเรียน", "ชดเชย", "สอบ" ตรงวันนั้นจริง

**ขอบเขตปัจจุบัน**

| อยู่ในระบบ | ยังไม่อยู่ในระบบ |
|---|---|
| ลงทะเบียนวิชา (ตรวจเวลาชน) | ถอนวิชา, จำกัดที่นั่ง |
| งดเรียน 1 ครั้ง / สอนชดเชย 1 ครั้ง / สอบนอกเวลา (ยกเลิกได้ถ้ายังไม่ถึงวัน) | ย้ายวันเรียนถาวรโดยอาจารย์ (ให้ staff แก้วิชาแทน) |
| ห้องเรียน + จองห้อง + ค้นหาห้องว่าง | แจ้งเตือนผ่าน LINE (รอขึ้น server จริง) |
| สอนร่วม, Dashboard, Audit Log, ยกเลิกฉุกเฉิน, OTP ยืนยันอีเมล | SMS จริง (รองบ Twilio) |
| ธีมมืด/สว่าง, ใช้บนมือถือได้ | ยังไม่ deploy ขึ้นอินเทอร์เน็ต |

---

## 2. ผู้ใช้และสิทธิ์

ระบบมี 6 บทบาท (role) แบ่งตามหลัก *Least Privilege* — ให้สิทธิ์เท่าที่จำเป็นต่อหน้าที่

| Role | ชื่อในระบบ | หน้าที่หลัก | ได้บัญชีมาอย่างไร |
|---|---|---|---|
| `student` | นักศึกษา | ลงทะเบียนวิชา ดูตารางเรียน/สอบ/ชดเชย รับแจ้งเตือน | สมัครเอง + ยืนยันอีเมล |
| `teacher` | อาจารย์ | งดเรียน สอนชดเชย จัดสอบ เปลี่ยนห้อง เพิ่มผู้สอนร่วม ดูสถิติ | สมัครเอง + ยืนยันอีเมล + **admin อนุมัติ** หรือ academic_staff สร้างให้ |
| `academic_staff` | เจ้าหน้าที่วิชาการ | ตั้งต้นเทอม: สร้างบัญชีอาจารย์ สร้าง/แก้วิชา จัดผู้สอนร่วม | admin สร้างให้ |
| `room_staff` | เจ้าหน้าที่ห้องเรียน | เพิ่ม/แก้/ปิดใช้งานห้อง จองและยกเลิกจองห้อง | admin สร้างให้ |
| `system_admin` | ผู้ดูแลระบบ | ช่วยเหลือผู้ใช้ (รีเซ็ตรหัสผ่าน) ยกเลิกคาบฉุกเฉิน ส่งประกาศ ดูภาพรวมและประวัติการใช้งาน | admin สร้างให้ |
| `admin` | แอดมิน | สิทธิ์สูงสุด: อนุมัติอาจารย์ ลบผู้ใช้ เปลี่ยน role ลบวิชา | คนแรกสร้างด้วยสคริปต์ `create-admin.js` |

**สิทธิ์ที่สำคัญ (สรุป)**

| ความสามารถ | student | teacher | academic_staff | room_staff | system_admin | admin |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| ลงทะเบียนวิชา | ✅ | | | | | |
| งด / ชดเชย / สอบ / ยกเลิกรายการเหล่านี้ | | ✅ วิชาที่สอน | | | | |
| สร้างวิชา | | ✅ | ✅ | | | |
| แก้วัน-เวลาวิชา | | | ✅ | | | ✅ |
| เปลี่ยนห้องประจำวิชา | | ✅ วิชาที่สอน | ✅ | | | ✅ |
| เพิ่ม/ลบผู้สอนร่วม | | ✅ เจ้าของวิชา | ✅ | | | ✅ |
| ดูตารางนักศึกษาในวิชา | | ✅ วิชาที่สอน | ✅ | | ✅ | ✅ |
| จัดการห้อง / จองห้อง | | | | ✅ | | ✅ |
| ค้นหาห้องว่าง | ✅* | ✅ | ✅ | ✅ | ✅ | ✅ |
| ยกเลิกคาบฉุกเฉิน (Break-glass) | | | | | ✅ | ✅ |
| รีเซ็ตรหัสผ่านให้ผู้อื่น | | | | | ✅ ยกเว้น admin | ✅ |
| อนุมัติอาจารย์ / ลบผู้ใช้ / เปลี่ยน role / ลบวิชา | | | | | | ✅ |
| ส่งประกาศ | | | | | ✅ | ✅ |
| Dashboard ภาพรวม + ประวัติการใช้งาน | | | | | ✅ | ✅ |
| Dashboard สถิติการสอนของตัวเอง | | ✅ | | | | |
| แจ้งปัญหา + ดูสถานะรายงานของตัวเอง | ✅ | ✅ | ✅ | ✅ | | |
| ดู / อัปเดตรายงานปัญหาทั้งหมด (ขึ้นที่หน้าภาพรวม) | | | | | ✅ | ✅ |

\* API อนุญาต แต่หน้าเว็บของนักศึกษาไม่มีเมนูนี้

> **ผู้สอนร่วม** มีสิทธิ์เท่าเจ้าของวิชาทุกอย่าง ยกเว้นการเพิ่ม/ลบผู้สอนร่วม
> **รายการที่ถูกยกเลิกฉุกเฉิน** อาจารย์ยกเลิกคืนเองไม่ได้

---

## 3. ความสามารถของระบบ

| กลุ่ม | ความสามารถ | รายละเอียดสำคัญ |
|---|---|---|
| **บัญชี** | สมัคร + ยืนยันอีเมลด้วย OTP | รหัส 6 หลัก หมดอายุ 10 นาที ผิดได้ 5 ครั้ง ขอใหม่ได้ทุก 60 วินาที |
| | เข้าสู่ระบบ / หมดอายุอัตโนมัติ | token อายุ 1 ชม. ต่ออายุเองระหว่างใช้งาน (สูงสุด 12 ชม.) ไม่ได้ใช้งาน 30 นาทีออกจากระบบ |
| | ออกจากระบบ | ยกเลิก session ที่ server ทันที → token เดิมใช้ไม่ได้อีก (เครื่องอื่นที่ล็อกอินอยู่ไม่โดนด้วย) |
| | เปลี่ยนรหัสผ่าน / รีเซ็ตให้ผู้อื่น | รีเซ็ตแล้วแจ้งเจ้าของบัญชี (ไม่ส่งรหัสผ่านในอีเมล) |
| **วิชา** | สร้าง / แก้ไข / ลบวิชา | ตรวจอาจารย์สอนซ้อนเวลาและห้องว่าง · แก้วัน-เวลาไม่ได้ถ้ามีงด/ชดเชยที่ยังไม่ถึงวัน |
| | สอนร่วม | ผู้สอนร่วมต้องว่างทุกสัปดาห์ในเวลาเรียนของวิชา |
| **ตารางเรียน** | ลงทะเบียน | ไม่ให้ลงวิชาที่เวลาชนกับวิชาที่ลงไว้แล้ว |
| | ตารางรายสัปดาห์ | เลื่อนดูสัปดาห์ก่อน/ถัดไป แสดงงด ชดเชย สอบ ตามวันจริง และสรุป "สัปดาห์นี้มีอะไรเปลี่ยน" |
| | งดเรียน 1 ครั้ง | ต้องเป็นวันเรียนของวิชาและยังไม่ผ่านไป |
| | สอนชดเชย 1 ครั้ง | งดวันเดิม + สอนวันใหม่ ตรวจผู้สอนทุกคน นักศึกษาทุกคน และห้อง |
| | สอบนอกเวลา | ตรวจตารางนักศึกษาและห้อง |
| | ยกเลิกการงด / การชดเชย | เฉพาะที่ยังไม่ถึงวัน และห้องเดิมต้องยังว่าง |
| **ห้องเรียน** | จัดการห้อง | ห้องที่เคยถูกใช้ลบไม่ได้ ให้ปิดใช้งานแทน (เก็บประวัติ) |
| | จองห้อง / ยกเลิกจอง | ยกเลิกเปลี่ยนสถานะ ไม่ลบทิ้ง |
| | ค้นหาห้องว่าง | ตามวันที่ หรือตามวันในสัปดาห์ (ทุกสัปดาห์) กรองจำนวนที่นั่งได้ |
| | ตารางการใช้ห้องรายวัน | รวมคาบเรียน สอบ ชดเชย การจอง |
| **แจ้งเตือน** | อัตโนมัติทุกการเปลี่ยนแปลง | อีเมล + SMS (จำลอง) + กล่องแจ้งเตือนในระบบ |
| | ประกาศ | ส่งถึงทุกคน หรือเฉพาะ role |
| **ผู้ดูแล** | Dashboard อาจารย์ | คาบตามตาราง งด ชดเชย ฉุกเฉิน สอบ ต่อวิชาและรายเดือน (ไม่นับรายการที่กดยกเลิกคืน) |
| | Dashboard admin | ภาพรวมระบบ ผู้ใช้แยก role อาจารย์ที่งด/ชดเชยมากสุด กิจกรรมล่าสุด |
| | Audit Log | ทุกการเปลี่ยนแปลงข้อมูล + ล็อกอินที่ล้มเหลว อ่านอย่างเดียว |
| | Break-glass | ยกเลิกคาบแทนอาจารย์กรณีฉุกเฉิน บังคับเหตุผล แจ้งทุกคน ติดป้ายใน log |
| **ความปลอดภัย** | Rate Limiting | ล็อกอินผิด 5 ครั้ง/15 นาที ต่อบัญชี, 20 ครั้ง/15 นาที ต่อ IP, API 300 ครั้ง/นาที |

---

## 4. สถาปัตยกรรมและเทคโนโลยี

```mermaid
flowchart LR
  subgraph Client["เบราว์เซอร์ (คอมพิวเตอร์ / มือถือ)"]
    UI["หน้าเว็บ Single Page<br/>HTML + JS + Bootstrap 5"]
  end
  subgraph Server["Node.js + Express"]
    MW["Middleware<br/>Rate Limit · JWT · Audit Log"]
    API["REST API<br/>src/routes + src/services"]
    NT["services/notify.js<br/>อีเมล / SMS / แจ้งเตือนในระบบ"]
  end
  DB[("PostgreSQL<br/>Supabase")]
  GM["Gmail SMTP"]
  SMS["SMS (จำลอง)"]

  UI -- "HTTPS + JSON<br/>Authorization: Bearer token" --> MW --> API
  API --> DB
  API --> NT
  NT --> GM
  NT --> SMS
  NT --> DB
```

| ส่วน | เทคโนโลยี |
|---|---|
| Frontend | HTML / CSS / JavaScript ล้วน (single page), Bootstrap 5.3, Bootstrap Icons, ธีมมืด/สว่าง |
| Backend | Node.js 24, Express 5 |
| ฐานข้อมูล | PostgreSQL บน Supabase (เชื่อมต่อแบบ SSL) |
| ยืนยันตัวตน | JWT (`jsonwebtoken`), รหัสผ่านและ OTP เก็บแบบ hash ด้วย `bcrypt` |
| แจ้งเตือน | `nodemailer` ผ่าน Gmail App Password |
| ป้องกันการโจมตี | `express-rate-limit` |

---

## 5. ฐานข้อมูล (ER Diagram)

ทั้งหมด 13 ตาราง

```mermaid
erDiagram
  users ||--o{ courses : "เป็นเจ้าของวิชา"
  users ||--o{ course_teachers : "สอนร่วม"
  courses ||--o{ course_teachers : "มีผู้สอนร่วม"
  users ||--o{ enrollments : "ลงทะเบียน"
  courses ||--o{ enrollments : "มีนักศึกษา"
  courses ||--o{ exams : "มีสอบ"
  courses ||--o{ cancelled_classes : "งดเรียน"
  courses ||--o{ makeup_classes : "สอนชดเชย"
  users ||--o{ notifications : "ได้รับ"
  courses |o--o{ notifications : "เกี่ยวกับ"
  users |o--o{ room_bookings : "จอง"
  rooms ||..o{ room_bookings : "room_code"
  rooms ||..o{ courses : "room"
  users ||--o| email_otps : "รหัสยืนยัน"
  users ||--o{ user_sessions : "ล็อกอินอยู่"
  users |o..o{ audit_logs : "ทำรายการ"

  users {
    int id PK
    text name
    text email UK
    text phone UK
    text password "bcrypt"
    text role "6 roles"
    text status "active/pending/rejected"
    int email_verified "0/1"
  }
  courses {
    int id PK
    text course_name
    int teacher_id FK "เจ้าของวิชา"
    text day_of_week
    text start_time
    text end_time
    text room
  }
  course_teachers {
    int course_id PK, FK
    int teacher_id PK, FK
    text added_at
  }
  enrollments {
    int id PK
    int student_id FK
    int course_id FK
  }
  exams {
    int id PK
    int course_id FK
    text exam_date
    text start_time
    text end_time
    text room
    text note
  }
  cancelled_classes {
    int id PK
    int course_id FK
    text cancel_date
    text reason
    int emergency "1 = ฉุกเฉิน"
    int cancelled_by FK
  }
  makeup_classes {
    int id PK
    int course_id FK
    text original_date
    text new_date
    text start_time
    text end_time
    text room
    text reason
  }
  notifications {
    int id PK
    int student_id FK "ผู้รับ"
    int course_id FK "null ได้"
    text message
    text sent_at
  }
  rooms {
    int id PK
    text code UK
    text building
    int capacity
    int is_active
  }
  room_bookings {
    int id PK
    text room_code
    int booked_by FK
    text booking_date
    text start_time
    text end_time
    text purpose
    text status "active/cancelled"
  }
  email_otps {
    int user_id PK, FK
    text code_hash
    bigint expires_at
    int attempts
    bigint sent_at
  }
  user_sessions {
    text id PK "เลข session สุ่ม"
    int user_id FK
    bigint created_at
    bigint expires_at "ล็อกอิน + 12 ชม."
  }
  audit_logs {
    int id PK
    int user_id
    text user_name
    text action
    text path
    text details "JSON ซ่อนรหัสผ่าน"
    int status
    text ip
    int emergency
    text created_at
  }
  problem_reports {
    int id PK
    int user_id "ไม่ผูก FK"
    text user_name
    text category
    text title
    text detail
    text status "open / in_progress / resolved"
    text admin_note
    text created_at
  }
```

**หลักการออกแบบที่สำคัญ**
- ตารางนักศึกษา**ไม่เก็บเวลาซ้ำ** อ้างอิงวิชาผ่าน `enrollments` → แก้เวลาวิชาครั้งเดียว ทุกคนเห็นทันที
- งด/ชดเชย **ไม่แก้ตาราง `courses`** แต่บันทึกเป็นรายการแยกตามวันที่ → สัปดาห์ถัดไปกลับเป็นปกติเอง
- ห้องเก็บเป็นรหัส (`A101`) ไม่ใช่ FK (เส้นประในแผนภาพ) → แก้รหัสห้องไม่ได้ ห้องที่เคยใช้ลบไม่ได้ ให้ปิดใช้งานแทน
- `audit_logs` และ `problem_reports` เก็บชื่อผู้ใช้ไว้ในตัว → ลบผู้ใช้แล้วประวัติ/รายงานยังอ่านได้

---

## 6. Use Case Diagram

Use Case Diagram แสดง**ว่าใคร (actor) ใช้ระบบทำอะไรได้บ้าง** · กรอบสี่เหลี่ยม = ขอบเขตระบบ · วงรี = use case
`<<include>>` = ทำทุกครั้งเป็นส่วนหนึ่งของ use case นั้น · `<<extend>>` = ทำเพิ่มเฉพาะบางกรณี · ลูกศรหัวสามเหลี่ยม = สืบทอดสิทธิ์ (แอดมินทำได้ทุกอย่างที่ผู้ดูแลระบบทำได้)

### 6.1 ภาพรวมทั้งระบบ

รวมทุก actor และทุก use case ไว้ในรูปเดียว แบ่งกลุ่มตามหมวด · ความสัมพันธ์ `<<include>>` / `<<extend>>` และบริการแจ้งเตือน ดูในรูปย่อย 6.2 – 6.5

![Use Case ภาพรวมทั้งระบบ](uml/uc-00-overview.svg)

<details>
<summary>โค้ด PlantUML</summary>

```plantuml
@startuml uc-00-overview
!pragma layout smetana
!theme plain
skinparam defaultFontName Tahoma
skinparam backgroundColor white
skinparam packageStyle rectangle
left to right direction
title Use Case ภาพรวม: ระบบตารางเรียนและแจ้งเตือน
caption ความสัมพันธ์ include / extend และบริการแจ้งเตือน ดูในรูป 6.2 – 6.5

actor "ผู้เยี่ยมชม" as Guest
actor "ผู้ใช้\n(ทุก role)" as User
actor "นักศึกษา" as Student
actor "อาจารย์" as Teacher
actor "เจ้าหน้าที่วิชาการ" as Staff

note bottom of User
  ผู้ใช้ที่เข้าสู่ระบบแล้วทุก role
  นักศึกษา อาจารย์ เจ้าหน้าที่ทั้ง 2 ฝ่าย
  ผู้ดูแลระบบ และแอดมิน
end note

rectangle "ระบบตารางเรียนและแจ้งเตือน" {
  package "บัญชีผู้ใช้" {
    usecase "UC-01 สมัครสมาชิก\n+ ยืนยันอีเมล OTP" as UC01
    usecase "UC-04 เข้าสู่ระบบ" as UC04
    usecase "UC-05 ออกจากระบบ" as UC05
    usecase "UC-06 เปลี่ยนรหัสผ่าน" as UC06
    usecase "UC-07 ดูการแจ้งเตือน" as UC07
    usecase "UC-08 แจ้งปัญหา" as UC08
  }
  package "วิชาและการลงทะเบียน" {
    usecase "UC-10 ลงทะเบียนวิชา" as UC10
    usecase "UC-11 ดูตารางเรียนรายสัปดาห์" as UC11
    usecase "UC-12 ดูตารางสอบ / คาบชดเชย" as UC12
    usecase "UC-13 สร้างวิชา" as UC13
    usecase "UC-14 แก้ไขวิชา" as UC14
    usecase "UC-15 เปลี่ยนห้องประจำวิชา" as UC15
    usecase "UC-16 จัดการผู้สอนร่วม" as UC16
    usecase "UC-21 ดูตารางนักศึกษาในวิชา" as UC21
    usecase "UC-22 ดูสรุปสถิติการสอน" as UC22
    usecase "UC-23 สร้างบัญชีอาจารย์" as UC23
  }
  package "การเปลี่ยนแปลงคาบเรียน" {
    usecase "UC-17 งดเรียน 1 ครั้ง" as UC17
    usecase "UC-18 สอนชดเชย 1 ครั้ง" as UC18
    usecase "UC-19 จัดสอบนอกเวลา" as UC19
    usecase "UC-20 ยกเลิกการงด / ชดเชย / สอบ" as UC20
  }
  package "ห้องเรียน" {
    usecase "UC-30 จัดการห้องเรียน" as UC30
    usecase "UC-31 จองห้อง / UC-32 ยกเลิกจอง" as UC31
    usecase "UC-33 ดูตารางการใช้ห้อง" as UC33
    usecase "UC-34 ค้นหาห้องว่าง" as UC34
  }
  package "การดูแลระบบ" {
    usecase "UC-40 ดูภาพรวมระบบ" as UC40
    usecase "UC-41 ดูผู้ใช้ / UC-42 รีเซ็ตรหัสผ่าน" as UC41
    usecase "UC-43 ยกเลิกคาบฉุกเฉิน" as UC43
    usecase "UC-44 ส่งประกาศ" as UC44
    usecase "UC-45 ดูประวัติการใช้งาน" as UC45
    usecase "UC-46 อนุมัติ / ปฏิเสธอาจารย์" as UC46
    usecase "UC-47 สร้างบัญชี / เปลี่ยน role / ลบผู้ใช้" as UC47
    usecase "UC-48 ลบวิชา" as UC48
    usecase "UC-49 จัดการรายงานปัญหา" as UC49
  }
}

actor "เจ้าหน้าที่ห้องเรียน" as RoomStaff
actor "ผู้ดูแลระบบ" as SysAdmin
actor "แอดมิน" as Admin
Admin -up-|> SysAdmin

Guest --> UC01
Guest --> UC04
User --> UC05
User --> UC06
User --> UC07
User --> UC08

Student --> UC10
Student --> UC11
Student --> UC12

Teacher --> UC13
Teacher --> UC15
Teacher --> UC16
Teacher --> UC17
Teacher --> UC18
Teacher --> UC19
Teacher --> UC20
Teacher --> UC21
Teacher --> UC22
Teacher --> UC34

Staff --> UC13
Staff --> UC14
Staff --> UC15
Staff --> UC16
Staff --> UC21
Staff --> UC23
Staff --> UC33

UC30 <-- RoomStaff
UC31 <-- RoomStaff
UC33 <-- RoomStaff
UC34 <-- RoomStaff

UC33 <-- SysAdmin
UC40 <-- SysAdmin
UC41 <-- SysAdmin
UC43 <-- SysAdmin
UC44 <-- SysAdmin
UC45 <-- SysAdmin
UC49 <-- SysAdmin
UC21 <-- SysAdmin

UC14 <-- Admin
UC30 <-- Admin
UC31 <-- Admin
UC46 <-- Admin
UC47 <-- Admin
UC48 <-- Admin
@enduml
```

</details>

### 6.2 บัญชีผู้ใช้

![Use Case: บัญชีผู้ใช้](uml/uc-01-accounts.svg)

<details>
<summary>โค้ด PlantUML</summary>

```plantuml
@startuml uc-01-accounts
!pragma layout smetana
!theme plain
skinparam defaultFontName Tahoma
skinparam backgroundColor white
left to right direction

actor "ผู้เยี่ยมชม\n(ยังไม่เข้าสู่ระบบ)" as Guest
actor "ผู้ใช้\n(ทุก role)" as User
actor "Gmail" as Mail <<ระบบภายนอก>>

rectangle "ระบบตารางเรียน: บัญชีผู้ใช้" {
  usecase "UC-01 สมัครสมาชิก" as UC01
  usecase "UC-02 ยืนยันอีเมลด้วย OTP" as UC02
  usecase "UC-03 ขอรหัส OTP ใหม่" as UC03
  usecase "UC-04 เข้าสู่ระบบ" as UC04
  usecase "UC-05 ออกจากระบบ" as UC05
  usecase "UC-06 เปลี่ยนรหัสผ่านตัวเอง" as UC06
  usecase "UC-07 ดูการแจ้งเตือน" as UC07
}

Guest --> UC01
Guest --> UC04
User --> UC05
User --> UC06
User --> UC07
UC01 ..> UC02 : <<include>>
UC03 ..> UC02 : <<extend>>
UC02 --> Mail
@enduml
```

</details>

### 6.3 วิชาและการลงทะเบียน

![Use Case: วิชาและการลงทะเบียน](uml/uc-02-courses.svg)

<details>
<summary>โค้ด PlantUML</summary>

```plantuml
@startuml uc-02-courses
!pragma layout smetana
!theme plain
skinparam defaultFontName Tahoma
skinparam backgroundColor white
left to right direction

actor "นักศึกษา" as Student
actor "อาจารย์" as Teacher
actor "เจ้าหน้าที่วิชาการ" as Staff
actor "บริการแจ้งเตือน\n(Gmail / SMS)" as Notify <<ระบบภายนอก>>

rectangle "ระบบตารางเรียน: วิชาและการลงทะเบียน" {
  usecase "UC-10 ลงทะเบียนวิชา" as UC10
  usecase "UC-11 ดูตารางเรียนรายสัปดาห์" as UC11
  usecase "UC-12 ดูตารางสอบ / คาบชดเชย" as UC12
  usecase "UC-13 สร้างวิชา" as UC13
  usecase "UC-14 แก้ไขวิชา (ชื่อ วัน เวลา)" as UC14
  usecase "UC-15 เปลี่ยนห้องประจำวิชา" as UC15
  usecase "UC-16 จัดการผู้สอนร่วม" as UC16
  usecase "UC-21 ดูตารางนักศึกษาในวิชา" as UC21
  usecase "UC-22 ดูสรุปสถิติการสอน" as UC22
  usecase "UC-23 สร้างบัญชีอาจารย์" as UC23
  usecase "ตรวจเวลาชน" as CHK
  usecase "ตรวจห้องว่าง" as ROOM
  usecase "แจ้งเตือนผู้เกี่ยวข้อง" as NTF
}

Student --> UC10
Student --> UC11
Student --> UC12
Teacher --> UC13
Teacher --> UC15
Teacher --> UC16
Teacher --> UC21
Teacher --> UC22
Staff --> UC13
Staff --> UC14
Staff --> UC15
Staff --> UC16
Staff --> UC21
Staff --> UC23

UC10 ..> CHK : <<include>>
UC13 ..> CHK : <<include>>
UC14 ..> CHK : <<include>>
UC15 ..> ROOM : <<include>>
UC14 ..> NTF : <<include>>
UC15 ..> NTF : <<include>>
NTF --> Notify
@enduml
```

</details>

### 6.4 การเปลี่ยนแปลงคาบเรียน

![Use Case: การเปลี่ยนแปลงคาบเรียน](uml/uc-03-class-changes.svg)

<details>
<summary>โค้ด PlantUML</summary>

```plantuml
@startuml uc-03-class-changes
!pragma layout smetana
!theme plain
skinparam defaultFontName Tahoma
skinparam backgroundColor white
left to right direction

actor "อาจารย์\n(เจ้าของวิชา / ผู้สอนร่วม)" as Teacher
actor "บริการแจ้งเตือน\n(Gmail / SMS)" as Notify <<ระบบภายนอก>>

rectangle "ระบบตารางเรียน: การเปลี่ยนแปลงคาบเรียน" {
  usecase "UC-17 งดเรียน 1 ครั้ง" as UC17
  usecase "UC-18 สอนชดเชย 1 ครั้ง" as UC18
  usecase "UC-19 จัดสอบนอกเวลา" as UC19
  usecase "UC-20 ยกเลิกการงด / ชดเชย / สอบ\n(ก่อนถึงวัน)" as UC20
  usecase "ตรวจตารางผู้สอนและนักศึกษา\nตามวันจริง" as CHK
  usecase "ตรวจห้องว่าง" as ROOM
  usecase "แจ้งเตือนนักศึกษาในวิชา" as NTF
}

Teacher --> UC17
Teacher --> UC18
Teacher --> UC19
Teacher --> UC20
UC18 ..> CHK : <<include>>
UC19 ..> CHK : <<include>>
UC18 ..> ROOM : <<include>>
UC19 ..> ROOM : <<include>>
UC20 ..> ROOM : <<include>>
UC17 ..> NTF : <<include>>
UC18 ..> NTF : <<include>>
UC19 ..> NTF : <<include>>
UC20 ..> NTF : <<include>>
NTF --> Notify
@enduml
```

</details>

### 6.5 ห้องเรียนและการดูแลระบบ

![Use Case: ห้องเรียนและการดูแลระบบ](uml/uc-04-rooms-admin.svg)

<details>
<summary>โค้ด PlantUML</summary>

```plantuml
@startuml uc-04-rooms-admin
!pragma layout smetana
!theme plain
skinparam defaultFontName Tahoma
skinparam backgroundColor white
left to right direction

actor "เจ้าหน้าที่ห้องเรียน" as RoomStaff
actor "ผู้ดูแลระบบ" as SysAdmin
actor "แอดมิน" as Admin
actor "บริการแจ้งเตือน\n(Gmail / SMS)" as Notify <<ระบบภายนอก>>

Admin -|> SysAdmin

rectangle "ระบบตารางเรียน: ห้องเรียนและการดูแลระบบ" {
  usecase "UC-30 จัดการห้องเรียน\n(เพิ่ม แก้ ปิดใช้งาน ลบ)" as UC30
  usecase "UC-31 จองห้อง" as UC31
  usecase "UC-32 ยกเลิกการจอง" as UC32
  usecase "UC-33 ดูตารางการใช้ห้อง" as UC33
  usecase "UC-34 ค้นหาห้องว่าง" as UC34
  usecase "UC-40 ดูภาพรวมระบบ" as UC40
  usecase "UC-41 ดูผู้ใช้ทั้งหมด" as UC41
  usecase "UC-42 รีเซ็ตรหัสผ่านผู้ใช้" as UC42
  usecase "UC-43 ยกเลิกคาบฉุกเฉิน" as UC43
  usecase "UC-44 ส่งประกาศ" as UC44
  usecase "UC-45 ดูประวัติการใช้งาน" as UC45
  usecase "UC-46 อนุมัติ / ปฏิเสธอาจารย์" as UC46
  usecase "UC-47 สร้างบัญชี / เปลี่ยน role / ลบผู้ใช้" as UC47
  usecase "UC-48 ลบวิชา" as UC48
  usecase "ตรวจห้องว่าง" as ROOM
  usecase "แจ้งเตือนผู้เกี่ยวข้อง" as NTF
}

RoomStaff --> UC30
RoomStaff --> UC31
RoomStaff --> UC32
RoomStaff --> UC33
RoomStaff --> UC34
SysAdmin --> UC33
SysAdmin --> UC40
SysAdmin --> UC41
SysAdmin --> UC42
SysAdmin --> UC43
SysAdmin --> UC44
SysAdmin --> UC45
Admin --> UC30
Admin --> UC31
Admin --> UC46
Admin --> UC47
Admin --> UC48

UC31 ..> ROOM : <<include>>
UC42 ..> NTF : <<include>>
UC43 ..> NTF : <<include>>
UC44 ..> NTF : <<include>>
UC46 ..> NTF : <<include>>
NTF --> Notify
@enduml
```

</details>

### 6.6 รายการ Use Case

| รหัส | Use Case | ผู้ใช้ (actor) | รายละเอียด |
|---|---|---|---|
| UC-01 | สมัครสมาชิก | ผู้เยี่ยมชม | สมัครเป็นนักศึกษาหรืออาจารย์ (อาจารย์ต้องรอแอดมินอนุมัติ) · รวม UC-02 |
| UC-02 | ยืนยันอีเมลด้วย OTP | ผู้เยี่ยมชม | กรอกรหัส 6 หลักจากอีเมล ภายใน 10 นาที ผิดได้ 5 ครั้ง |
| UC-03 | ขอรหัส OTP ใหม่ | ผู้เยี่ยมชม | ขอได้ทุก 60 วินาที (ส่วนขยายของ UC-02) |
| UC-04 | เข้าสู่ระบบ | ผู้เยี่ยมชม | ต้องยืนยันอีเมลแล้ว และบัญชีอยู่สถานะใช้งาน |
| UC-05 | ออกจากระบบ | ผู้ใช้ทุก role | ยกเลิก session ที่ server token ใช้ไม่ได้ทันที |
| UC-06 | เปลี่ยนรหัสผ่านตัวเอง | ผู้ใช้ทุก role | ต้องกรอกรหัสผ่านเดิม |
| UC-07 | ดูการแจ้งเตือน | ผู้ใช้ทุก role | ข้อความล่าสุด 100 รายการ |
| UC-08 | แจ้งปัญหา | ผู้ใช้ทุก role | เลือกประเภท + หัวข้อ + รายละเอียด · ดูสถานะและคำตอบของรายงานตัวเอง |
| UC-10 | ลงทะเบียนวิชา | นักศึกษา | ไม่ให้ลงวิชาที่เวลาชนกับวิชาที่ลงไว้แล้ว |
| UC-11 | ดูตารางเรียนรายสัปดาห์ | นักศึกษา | แสดงงด / ชดเชย / สอบ ตามวันจริง |
| UC-12 | ดูตารางสอบ / คาบชดเชย | นักศึกษา | |
| UC-13 | สร้างวิชา | อาจารย์, เจ้าหน้าที่วิชาการ | ตรวจอาจารย์สอนซ้อนและห้องว่าง |
| UC-14 | แก้ไขวิชา (ชื่อ วัน เวลา) | เจ้าหน้าที่วิชาการ, แอดมิน | ตรวจผู้สอนและนักศึกษาชน · แจ้งทุกคนในวิชา |
| UC-15 | เปลี่ยนห้องประจำวิชา | อาจารย์, เจ้าหน้าที่วิชาการ, แอดมิน | ห้องต้องว่างทุกสัปดาห์ในเวลาเรียน · แจ้งนักศึกษา |
| UC-16 | จัดการผู้สอนร่วม | เจ้าของวิชา, เจ้าหน้าที่วิชาการ, แอดมิน | ผู้สอนร่วมต้องว่างในเวลาเรียน |
| UC-17 | งดเรียน 1 ครั้ง | อาจารย์ | แจ้งนักศึกษาทุกคน |
| UC-18 | สอนชดเชย 1 ครั้ง | อาจารย์ | ตรวจผู้สอน นักศึกษา ห้อง ตามวันจริง · แจ้งนักศึกษา |
| UC-19 | จัดสอบนอกเวลา | อาจารย์ | ตรวจตารางนักศึกษาและห้อง · แจ้งนักศึกษา |
| UC-20 | ยกเลิกการงด / ชดเชย / สอบ | อาจารย์ | ได้เฉพาะที่ยังไม่ถึงวัน และไม่ใช่รายการฉุกเฉิน |
| UC-21 | ดูตารางนักศึกษาในวิชา | อาจารย์, เจ้าหน้าที่วิชาการ, ผู้ดูแลระบบ, แอดมิน | อาจารย์ดูได้เฉพาะวิชาที่ตนสอน |
| UC-22 | ดูสรุปสถิติการสอน | อาจารย์ | งด / ชดเชย / สอบ ต่อเทอม พร้อมกราฟรายเดือน |
| UC-23 | สร้างบัญชีอาจารย์ | เจ้าหน้าที่วิชาการ, แอดมิน | ใช้งานได้ทันที ไม่ต้องรออนุมัติ |
| UC-30 | จัดการห้องเรียน | เจ้าหน้าที่ห้องเรียน, แอดมิน | ห้องที่เคยถูกใช้ลบไม่ได้ ให้ปิดใช้งานแทน |
| UC-31 | จองห้อง | เจ้าหน้าที่ห้องเรียน, แอดมิน | ตรวจกับคาบประจำ สอบ ชดเชย และการจองอื่น |
| UC-32 | ยกเลิกการจอง | เจ้าหน้าที่ห้องเรียน, แอดมิน | เปลี่ยนสถานะ เก็บประวัติไว้ |
| UC-33 | ดูตารางการใช้ห้อง | เจ้าหน้าที่ห้องเรียน, เจ้าหน้าที่วิชาการ, ผู้ดูแลระบบ, แอดมิน | รายวัน รวมทุกอย่างที่ใช้ห้อง |
| UC-34 | ค้นหาห้องว่าง | อาจารย์, เจ้าหน้าที่ทุกฝ่าย, ผู้ดูแลระบบ, แอดมิน | ตามวันที่ หรือทุกสัปดาห์ กรองจำนวนที่นั่งได้ |
| UC-40 | ดูภาพรวมระบบ | ผู้ดูแลระบบ, แอดมิน | Dashboard ตัวเลขทั้งระบบ |
| UC-41 | ดูผู้ใช้ทั้งหมด | ผู้ดูแลระบบ (อ่านอย่างเดียว), แอดมิน | |
| UC-42 | รีเซ็ตรหัสผ่านผู้ใช้ | ผู้ดูแลระบบ (ยกเว้นบัญชีแอดมิน), แอดมิน | แจ้งเจ้าของบัญชี |
| UC-43 | ยกเลิกคาบฉุกเฉิน | ผู้ดูแลระบบ, แอดมิน | บังคับเหตุผล · แจ้งด่วนทุกคนในวิชา · ติดป้ายใน Audit Log |
| UC-44 | ส่งประกาศ | ผู้ดูแลระบบ, แอดมิน | ถึงทุกคน หรือเฉพาะ role |
| UC-45 | ดูประวัติการใช้งาน | ผู้ดูแลระบบ, แอดมิน | อ่านอย่างเดียว |
| UC-46 | อนุมัติ / ปฏิเสธอาจารย์ | แอดมิน | อนุมัติได้เมื่อผู้สมัครยืนยันอีเมลแล้ว · แจ้งผลทางอีเมล |
| UC-47 | สร้างบัญชี / เปลี่ยน role / ลบผู้ใช้ | แอดมิน | ลบตัวเอง หรือลบอาจารย์ที่ยังมีวิชาไม่ได้ |
| UC-48 | ลบวิชา | แอดมิน | ลบข้อมูลที่ผูกกับวิชาทั้งหมด |
| UC-49 | จัดการรายงานปัญหา | ผู้ดูแลระบบ, แอดมิน | รายงานใหม่ขึ้นที่หน้าภาพรวม · เปลี่ยนสถานะ + ตอบกลับ → แจ้งผู้แจ้งในระบบ |

---

## 7. Sitemap

> อัปเดตตามโค้ดล่าสุด (ต.ค. 2569) — เมนูจริงอยู่ที่ `MENUS` ใน `public/js/app/router.js` ถ้าเพิ่ม/ย้ายเมนู ให้แก้หัวข้อนี้ด้วย

อ่านแผนผัง: **ชั้นบนสุด** = role (หลังเข้าสู่ระบบ) · **ชั้นที่ 2** = เมนู (เรียงตามลำดับในเมนูจริง ซ้าย → ขวา) · **ชั้นที่ 3** = หน้าย่อย / ปุ่มสำคัญในหน้านั้น
ทุก role มีแถบบนเหมือนกัน: สลับธีมมืด/สว่าง · เปลี่ยนรหัสผ่าน · ออกจากระบบ · บนมือถือเมนูอยู่แถบล่าง (4 เมนูแรก + ปุ่ม "เพิ่มเติม")

### 7.1 ภาพรวมทั้งระบบ

```mermaid
flowchart TD
  HOME["🌐 หน้าเว็บ<br/>ระบบตารางเรียน"]:::top
  HOME --> LOGIN["เข้าสู่ระบบ"]:::menu
  HOME --> REG["สมัครสมาชิก"]:::menu
  HOME --> PRIV["นโยบาย<br/>ความเป็นส่วนตัว"]:::menu
  LOGIN --> L1["• อีเมล + รหัสผ่าน<br/>• จดจำเครื่องนี้ (นักศึกษา)"]:::sub
  REG --> R1["• นักศึกษา / อาจารย์<br/>• ยืนยันอีเมล (รหัส 6 หลัก)<br/>• อาจารย์รอแอดมินอนุมัติ"]:::sub
  L1 --> S["นักศึกษา"]:::student
  L1 --> T["อาจารย์"]:::teacher
  L1 --> AS["เจ้าหน้าที่วิชาการ"]:::staff
  L1 --> RS["เจ้าหน้าที่ห้องเรียน"]:::room
  L1 --> SA["ผู้ดูแลระบบ"]:::sysadmin
  L1 --> AD["แอดมิน"]:::admin

  classDef top fill:#4f46e5,stroke:#3730a3,color:#ffffff,font-weight:bold
  classDef menu fill:#ffffff,stroke:#6366f1,color:#1e1b4b,stroke-width:2px
  classDef sub fill:#f8fafc,stroke:#94a3b8,color:#334155
  classDef student fill:#dbeafe,stroke:#2563eb,color:#1e3a8a,font-weight:bold
  classDef teacher fill:#dcfce7,stroke:#16a34a,color:#14532d,font-weight:bold
  classDef staff fill:#fef3c7,stroke:#d97706,color:#78350f,font-weight:bold
  classDef room fill:#cffafe,stroke:#0891b2,color:#164e63,font-weight:bold
  classDef sysadmin fill:#fce7f3,stroke:#db2777,color:#831843,font-weight:bold
  classDef admin fill:#ede9fe,stroke:#7c3aed,color:#3b0764,font-weight:bold
```

### 7.2 นักศึกษา (6 เมนู)

```mermaid
flowchart TD
  R["🎓 นักศึกษา"]:::role
  R --> M1["ตารางเรียน"]:::menu
  R --> M2["การแจ้งเตือน"]:::menu
  R --> M3["คาบสอนชดเชย"]:::menu
  R --> M4["ตารางสอบ"]:::menu
  R --> M5["ลงทะเบียนวิชา"]:::menu
  R --> M6["แจ้งปัญหา"]:::menu
  M1 --> P1["• การ์ดคาบถัดไป<br/>• ตารางรายสัปดาห์<br/>• รายละเอียดคาบ<br/>• วิชาที่ลงทะเบียน"]:::sub
  M2 --> P2["• รายการแจ้งเตือน<br/>• อ่านแล้ว / ยังไม่อ่าน<br/>• ดูในตาราง"]:::sub
  M3 --> P3["• รายการคาบชดเชย<br/>ของทุกวิชาที่ลง"]:::sub
  M4 --> P4["• รายการสอบนอกเวลา<br/>ของทุกวิชาที่ลง"]:::sub
  M5 --> P5["• รายการวิชา<br/>• ลงทะเบียน<br/>(เช็คเวลาชน)"]:::sub
  M6 --> P6["• ฟอร์มแจ้งปัญหา<br/>• รายงานของฉัน<br/>+ คำตอบจากผู้ดูแล"]:::sub

  classDef role fill:#2563eb,stroke:#1e3a8a,color:#ffffff,font-weight:bold
  classDef menu fill:#dbeafe,stroke:#2563eb,color:#1e3a8a,stroke-width:2px
  classDef sub fill:#f8fafc,stroke:#93c5fd,color:#334155
```

### 7.3 อาจารย์ (8 เมนู)

```mermaid
flowchart TD
  R["👩‍🏫 อาจารย์"]:::role
  R --> M1["วิชาของฉัน"]:::menu
  R --> M2["การแจ้งเตือน"]:::menu
  R --> M3["ตารางสอน"]:::menu
  R --> M4["นักศึกษาของฉัน"]:::menu
  R --> M5["สรุปสถิติ"]:::menu
  R --> M6["ตารางการใช้ห้อง"]:::menu
  R --> M7["ค้นหาห้องว่าง"]:::menu
  R --> M8["แจ้งปัญหา"]:::menu
  M1 --> P1["• วันนี้คุณสอน<br/>(งด / ชดเชย / งดทุกคาบ)<br/>• นักศึกษาในวิชา<br/>• ผู้สอนร่วม<br/>• งดเรียน<br/>• สอนชดเชย<br/>• สอบนอกเวลา<br/>• เปลี่ยนห้อง<br/>• ประวัติการเปลี่ยนแปลง<br/>• สร้างวิชา"]:::sub
  M2 --> P2["• รายการแจ้งเตือน<br/>• อ่านแล้ว / ยังไม่อ่าน<br/>• ดูในตาราง"]:::sub
  M3 --> P3["• ตารางรายสัปดาห์<br/>• ลากคาบ = สอนชดเชย<br/>• รายละเอียดคาบ"]:::sub
  M4 --> P4["• ค้นหา<br/>• ตารางของ<br/>นักศึกษาแต่ละคน"]:::sub
  M5 --> P5["• เลือกช่วงวันที่<br/>• การ์ดตัวเลข<br/>• กราฟรายเดือน<br/>• ตารางแยกวิชา"]:::sub
  M6 --> P6["• ทุกห้อง × ทุกวัน<br/>• ★ วิชาของฉัน"]:::sub
  M7 --> P7["• เลือกวัน เวลา<br/>จำนวนที่นั่ง<br/>• ห้องที่ว่าง"]:::sub
  M8 --> P8["• ฟอร์มแจ้งปัญหา<br/>• รายงานของฉัน"]:::sub
  P1 --> F["ฟอร์มสอนชดเชย / สอบ<br/>• แถบช่วงว่างของวัน<br/>• เลือกห้องว่าง<br/>• ดูตารางนักศึกษาที่ชน"]:::form

  classDef role fill:#16a34a,stroke:#14532d,color:#ffffff,font-weight:bold
  classDef menu fill:#dcfce7,stroke:#16a34a,color:#14532d,stroke-width:2px
  classDef sub fill:#f8fafc,stroke:#86efac,color:#334155
  classDef form fill:#ffffff,stroke:#16a34a,color:#14532d,stroke-dasharray:5 3
```

### 7.4 เจ้าหน้าที่วิชาการ (7 เมนู)

```mermaid
flowchart TD
  R["🗂️ เจ้าหน้าที่วิชาการ"]:::role
  R --> M1["วิชาทั้งหมด"]:::menu
  R --> M2["บัญชีอาจารย์"]:::menu
  R --> M3["ห้องเรียน"]:::menu
  R --> M4["ตารางการใช้ห้อง"]:::menu
  R --> M5["ค้นหาห้องว่าง"]:::menu
  R --> M6["แจ้งปัญหา"]:::menu
  R --> M7["การแจ้งเตือน"]:::menu
  M1 --> P1["• สร้างวิชา<br/>• แก้ไขวิชา<br/>• นักศึกษา<br/>• ผู้สอน<br/>• สอบ<br/>• เปลี่ยนห้อง"]:::sub
  M2 --> P2["• รายชื่ออาจารย์<br/>• สร้างบัญชีอาจารย์"]:::sub
  M3 --> P3["• รายชื่อห้อง<br/>• ตารางห้องรายวัน<br/>• ตารางห้องรายสัปดาห์"]:::sub
  M4 --> P4["• ทุกห้อง × ทุกวัน<br/>• กดช่อง = ตารางห้องวันนั้น"]:::sub
  M5 --> P5["• เลือกวัน เวลา<br/>จำนวนที่นั่ง<br/>• ห้องที่ว่าง"]:::sub
  M6 --> P6["• ฟอร์มแจ้งปัญหา<br/>• รายงานของฉัน"]:::sub
  M7 --> P7["• รายการแจ้งเตือน"]:::sub

  classDef role fill:#d97706,stroke:#78350f,color:#ffffff,font-weight:bold
  classDef menu fill:#fef3c7,stroke:#d97706,color:#78350f,stroke-width:2px
  classDef sub fill:#f8fafc,stroke:#fcd34d,color:#334155
```

### 7.5 เจ้าหน้าที่ห้องเรียน (6 เมนู)

```mermaid
flowchart TD
  R["🏫 เจ้าหน้าที่ห้องเรียน"]:::role
  R --> M1["จัดการห้องเรียน"]:::menu
  R --> M2["การจองห้อง"]:::menu
  R --> M3["ตารางการใช้ห้อง"]:::menu
  R --> M4["ค้นหาห้องว่าง"]:::menu
  R --> M5["แจ้งปัญหา"]:::menu
  R --> M6["การแจ้งเตือน"]:::menu
  M1 --> P1["• เพิ่ม / แก้ไขห้อง<br/>• ปิดใช้งาน / ลบห้อง<br/>• ตารางห้องรายวัน<br/>(จองห้อง · ยกเลิกจอง)<br/>• ตารางห้องรายสัปดาห์"]:::sub
  M2 --> P2["• รายการจองทั้งหมด<br/>• กรองวันที่ / สถานะ<br/>• ยกเลิกจอง"]:::sub
  M3 --> P3["• ทุกห้อง × ทุกวัน<br/>• กดช่อง = ตารางห้องวันนั้น"]:::sub
  M4 --> P4["• เลือกวัน เวลา<br/>จำนวนที่นั่ง<br/>• ห้องที่ว่าง"]:::sub
  M5 --> P5["• ฟอร์มแจ้งปัญหา<br/>• รายงานของฉัน"]:::sub
  M6 --> P6["• รายการแจ้งเตือน"]:::sub

  classDef role fill:#0891b2,stroke:#164e63,color:#ffffff,font-weight:bold
  classDef menu fill:#cffafe,stroke:#0891b2,color:#164e63,stroke-width:2px
  classDef sub fill:#f8fafc,stroke:#67e8f9,color:#334155
```

### 7.6 ผู้ดูแลระบบ (11 เมนู)

เมนูมีมาก จึงจัดเป็น 4 กลุ่มและวาดจากซ้ายไปขวาให้อ่านง่าย (ในเมนูจริงไม่มีหัวกลุ่ม)

```mermaid
flowchart LR
  R["🛡️ ผู้ดูแลระบบ"]:::role
  R --> G1["ภาพรวมและติดตาม"]:::group
  R --> G2["ผู้ใช้และรายวิชา"]:::group
  R --> G3["ห้องเรียน"]:::group
  R --> G4["สื่อสาร"]:::group
  G1 --> M1["ภาพรวม"]:::menu --> P1["• สถิติในช่วงวันที่<br/>• ผู้ใช้แยก role<br/>• สรุปรายงานปัญหา<br/>• กิจกรรมล่าสุด"]:::sub
  G1 --> M2["รายงานปัญหา"]:::menu --> P2["• กรองตามสถานะ<br/>• เปลี่ยนสถานะ<br/>• ตอบกลับ"]:::sub
  G1 --> M3["ประวัติการใช้งาน"]:::menu --> P3["• กรองวันที่ / ค้นหา<br/>• เฉพาะฉุกเฉิน"]:::sub
  G2 --> M4["ผู้ใช้ทั้งหมด"]:::menu --> P4["• ค้นหา<br/>• รีเซ็ตรหัสผ่าน<br/>(ยกเว้นแอดมิน<br/>และผู้ดูแลระบบ)"]:::sub
  G2 --> M5["วิชาทั้งหมด"]:::menu --> P5["• นักศึกษา / สอบ / ผู้สอน<br/>• ยกเลิกฉุกเฉิน"]:::sub
  G3 --> M6["ห้องเรียน"]:::menu --> P6["• รายชื่อห้อง<br/>• ตารางห้อง<br/>รายวัน / รายสัปดาห์"]:::sub
  G3 --> M7["การจองห้อง"]:::menu --> P7["• รายการจองทั้งหมด<br/>(ดูอย่างเดียว)"]:::sub
  G3 --> M8["ตารางการใช้ห้อง"]:::menu
  G3 --> M9["ค้นหาห้องว่าง"]:::menu
  G4 --> M10["ส่งประกาศ"]:::menu --> P10["• ถึงทุกคน<br/>หรือทุกคนใน role"]:::sub
  G4 --> M11["การแจ้งเตือน"]:::menu

  classDef role fill:#db2777,stroke:#831843,color:#ffffff,font-weight:bold
  classDef group fill:#ffffff,stroke:#db2777,color:#831843,stroke-dasharray:5 3
  classDef menu fill:#fce7f3,stroke:#db2777,color:#831843,stroke-width:2px
  classDef sub fill:#f8fafc,stroke:#f9a8d4,color:#334155
```

### 7.7 แอดมิน (12 เมนู)

สิทธิ์สูงสุด: ทำได้ทุกอย่างของผู้ดูแลระบบ + อนุมัติอาจารย์ · จัดการผู้ใช้ · ลบวิชา · จัดการห้องและการจอง (จัดกลุ่มและวาดจากซ้ายไปขวาเหมือนข้อ 7.6)

```mermaid
flowchart LR
  R["👑 แอดมิน"]:::role
  R --> G1["ภาพรวมและติดตาม"]:::group
  R --> G2["ผู้ใช้และรายวิชา"]:::group
  R --> G3["ห้องเรียน"]:::group
  R --> G4["สื่อสาร"]:::group
  G1 --> M1["ภาพรวม"]:::menu --> P1["• สถิติในช่วงวันที่<br/>• ผู้ใช้แยก role<br/>• สรุปรายงานปัญหา<br/>• กิจกรรมล่าสุด"]:::sub
  G1 --> M2["รายงานปัญหา"]:::menu --> P2["• กรองตามสถานะ<br/>• เปลี่ยนสถานะ<br/>• ตอบกลับ"]:::sub
  G1 --> M3["ประวัติการใช้งาน"]:::menu --> P3["• กรองวันที่ / ค้นหา<br/>• เฉพาะฉุกเฉิน"]:::sub
  G2 --> M4["รออนุมัติ"]:::menu --> P4["• อาจารย์ที่สมัครเอง<br/>• อนุมัติ / ปฏิเสธ"]:::sub
  G2 --> M5["ผู้ใช้ทั้งหมด"]:::menu --> P5["• สร้างบัญชี<br/>• เปลี่ยน role<br/>• รีเซ็ตรหัสผ่าน<br/>• ลบผู้ใช้"]:::sub
  G2 --> M6["วิชาทั้งหมด"]:::menu --> P6["• แก้ไข / เปลี่ยนห้อง<br/>• นักศึกษา / สอบ / ผู้สอน<br/>• ยกเลิกฉุกเฉิน<br/>• ลบวิชา"]:::sub
  G3 --> M7["ห้องเรียน"]:::menu --> P7["• เพิ่ม / แก้ / ลบห้อง<br/>• ตารางห้องรายวัน<br/>(จองห้อง · ยกเลิกจอง)"]:::sub
  G3 --> M8["การจองห้อง"]:::menu --> P8["• รายการจอง<br/>• ยกเลิกจอง"]:::sub
  G3 --> M9["ตารางการใช้ห้อง"]:::menu
  G3 --> M10["ค้นหาห้องว่าง"]:::menu
  G4 --> M11["ส่งประกาศ"]:::menu --> P11["• ถึงทุกคน<br/>หรือทุกคนใน role"]:::sub
  G4 --> M12["การแจ้งเตือน"]:::menu

  classDef role fill:#7c3aed,stroke:#3b0764,color:#ffffff,font-weight:bold
  classDef group fill:#ffffff,stroke:#7c3aed,color:#3b0764,stroke-dasharray:5 3
  classDef menu fill:#ede9fe,stroke:#7c3aed,color:#3b0764,stroke-width:2px
  classDef sub fill:#f8fafc,stroke:#c4b5fd,color:#334155
```

### 7.8 สรุปเมนู × role

**◆** = มีเมนูนี้ และอยู่ในแถบล่างของมือถือด้วย · **●** = มีเมนูนี้ (มือถืออยู่ใต้ปุ่ม "เพิ่มเติม") · ว่าง = ไม่มีเมนูนี้

| เมนู | นักศึกษา | อาจารย์ | จนท. วิชาการ | จนท. ห้องเรียน | ผู้ดูแลระบบ | แอดมิน |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| ตารางเรียน | ◆ | | | | | |
| ตารางสอน | | ◆ | | | | |
| ตารางสอบ | ◆ | | | | | |
| คาบสอนชดเชย | ◆ | | | | | |
| ลงทะเบียนวิชา | ● | | | | | |
| วิชาของฉัน | | ◆ | | | | |
| นักศึกษาของฉัน | | ◆ | | | | |
| สรุปสถิติ | | ● | | | | |
| วิชาทั้งหมด | | | ◆ | | ◆ | ● |
| บัญชีอาจารย์ | | | ◆ | | | |
| ห้องเรียน / จัดการห้องเรียน | | | ◆ | ◆ | ● | ● |
| การจองห้อง | | | | ◆ | ● | ● |
| ตารางการใช้ห้อง | | ● | ◆ | ◆ | ● | ● |
| ค้นหาห้องว่าง | | ● | ● | ◆ | ● | ● |
| ภาพรวม | | | | | ◆ | ◆ |
| รออนุมัติ | | | | | | ◆ |
| ผู้ใช้ทั้งหมด | | | | | ◆ | ◆ |
| รายงานปัญหา | | | | | ◆ | ◆ |
| ส่งประกาศ | | | | | ● | ● |
| ประวัติการใช้งาน | | | | | ● | ● |
| การแจ้งเตือน | ◆ | ◆ | ● | ● | ● | ● |
| แจ้งปัญหา | ● | ● | ● | ● | | |
| **รวม** | **6** | **8** | **7** | **6** | **11** | **12** |

### 7.9 ลิงก์ที่เปิดหน้าได้โดยตรง

| ลิงก์ | เปิดหน้าไหน |
|---|---|
| `/` | หน้าเข้าสู่ระบบ (ล็อกอินอยู่แล้ว = เมนูแรกของ role) |
| `/#<เมนู>` เช่น `/#courses`, `/#notifications` | เมนูนั้น (ถ้า role ไม่มีเมนูนี้ จะเปิดเมนูแรกแทน) |
| `/#schedule?week=YYYY-MM-DD` · `/#timetable?week=YYYY-MM-DD` | ตารางเรียน / ตารางสอน ที่สัปดาห์นั้น (ลิงก์ "ดูในตาราง" จากการแจ้งเตือน) |
| `/privacy.html` | นโยบายความเป็นส่วนตัว (เปิดได้โดยไม่ต้องล็อกอิน) |

---

## 8. User Flow

User Flow แสดง**เส้นทางที่ผู้ใช้กดผ่านหน้าจอ** เพื่อทำงานหนึ่งอย่างให้สำเร็จ เขียนเป็น UML Activity Diagram
สัญลักษณ์: ● จุดเริ่ม · ▭ ขั้นตอนที่ผู้ใช้ทำ (ตัวหนา = ชื่อเมนู/ปุ่ม) · ◇ จุดตัดสินใจ · ลูกศรย้อนกลับ = ทำซ้ำจนผ่าน · ◉ จบ

### 8.1 สมัครสมาชิกและเข้าสู่ระบบครั้งแรก (นักศึกษา / อาจารย์)

เกี่ยวข้องกับ UC-01, UC-02, UC-04

![User Flow: สมัครสมาชิกและเข้าสู่ระบบครั้งแรก (นักศึกษา / อาจารย์)](uml/uf-01-register.svg)

<details>
<summary>โค้ด PlantUML</summary>

```plantuml
@startuml uf-01-register
!theme plain
skinparam defaultFontName Tahoma
skinparam backgroundColor white
title UF-01 สมัครสมาชิกและเข้าสู่ระบบครั้งแรก (นักศึกษา / อาจารย์)

start
:เปิดเว็บไซต์;
:กดแท็บ **สมัครสมาชิก**;
repeat
  :กรอกชื่อ อีเมล เบอร์โทร รหัสผ่าน
  เลือก นักศึกษา หรือ อาจารย์;
repeat while (อีเมลหรือเบอร์โทรซ้ำ?) is (ซ้ำ) not (ไม่ซ้ำ)
:หน้า **ยืนยันอีเมล**
เปิดอีเมลดูรหัส 6 หลัก;
repeat
  :กรอกรหัสยืนยัน;
  backward:กด **ส่งรหัสใหม่**;
repeat while (รหัสผิดหรือหมดอายุ?) is (ใช่) not (ถูกต้อง)
if (สมัครเป็นอาจารย์?) then (ใช่)
  :รอ admin อนุมัติ
  ได้อีเมลแจ้งเมื่ออนุมัติ;
else (นักศึกษา)
endif
:เข้าสู่ระบบด้วยอีเมล + รหัสผ่าน;
:เข้าหน้าหลักตาม role;
stop
@enduml
```

</details>

### 8.2 นักศึกษา: ลงทะเบียนวิชาและดูตาราง

เกี่ยวข้องกับ UC-10, UC-11

![User Flow: นักศึกษา: ลงทะเบียนวิชาและดูตาราง](uml/uf-02-student-enroll.svg)

<details>
<summary>โค้ด PlantUML</summary>

```plantuml
@startuml uf-02-student-enroll
!theme plain
skinparam defaultFontName Tahoma
skinparam backgroundColor white
title UF-02 นักศึกษา: ลงทะเบียนวิชาและดูตาราง

start
:เข้าสู่ระบบแล้ว;
:เมนู **ลงทะเบียนวิชา**;
repeat
  :เลือกวิชา กด **ลงทะเบียน**;
  backward:แจ้ง "เวลาเรียนชน";
repeat while (เวลาชนกับวิชาที่ลงไว้?) is (ชน) not (ไม่ชน)
:ลงทะเบียนสำเร็จ;
:เมนู **ตารางเรียน**
ดูตารางรายสัปดาห์ เลื่อนดูสัปดาห์ก่อน/ถัดไปได้;
if (มีป้าย งดเรียน / ชดเชย / สอบ?) then (มี)
  :อ่านเหตุผลและเวลาใหม่
  หรือดูที่เมนู **การแจ้งเตือน**;
else (ไม่มี)
endif
:รู้ตารางเรียนที่ถูกต้องของสัปดาห์;
stop
@enduml
```

</details>

### 8.3 อาจารย์: งดเรียนและสอนชดเชย

เกี่ยวข้องกับ UC-17, UC-18, UC-20

![User Flow: อาจารย์: งดเรียนและสอนชดเชย](uml/uf-03-teacher-cancel-makeup.svg)

<details>
<summary>โค้ด PlantUML</summary>

```plantuml
@startuml uf-03-teacher-cancel-makeup
!theme plain
skinparam defaultFontName Tahoma
skinparam backgroundColor white
title UF-03 อาจารย์: งดเรียนและสอนชดเชย

start
:เมนู **วิชาของฉัน**;
if (ต้องการสอนชดเชยด้วยไหม?) then (ไม่ งดอย่างเดียว)
  :กด **งดเรียน 1 ครั้ง**
  เลือกวันที่ + เหตุผล;
else (สอนชดเชย)
  :กด **ตารางนักศึกษา**
  ดูช่วงที่ทุกคนว่าง (ไม่บังคับ);
  repeat
    :กด **สอนชดเชย**
    เลือกวันที่งด วันใหม่ เวลา ห้อง;
    backward:เห็นรายชื่อคน/วิชาที่ชน;
  repeat while (ผู้สอน นักศึกษา หรือห้อง ไม่ว่าง?) is (ไม่ว่าง) not (ว่างทั้งหมด)
endif
:ระบบบันทึก + แจ้งนักศึกษาอัตโนมัติ;
if (ต้องการยกเลิกภายหลัง?) then (ใช่)
  :กด **ประวัติ / ยกเลิกการงด**
  ยกเลิกได้ถ้ายังไม่ถึงวัน;
  :กลับมาเรียนตามปกติ + แจ้งนักศึกษา;
else (ไม่)
endif
:นักศึกษาทุกคนรู้ และตารางอัปเดตแล้ว;
stop
@enduml
```

</details>

### 8.4 อาจารย์: เพิ่มผู้สอนร่วมและดูสถิติ

เกี่ยวข้องกับ UC-16, UC-22

![User Flow: อาจารย์: เพิ่มผู้สอนร่วมและดูสถิติ](uml/uf-04-teacher-coteach-stats.svg)

<details>
<summary>โค้ด PlantUML</summary>

```plantuml
@startuml uf-04-teacher-coteach-stats
!theme plain
skinparam defaultFontName Tahoma
skinparam backgroundColor white
title UF-04 อาจารย์: เพิ่มผู้สอนร่วมและดูสถิติ

start
:เมนู **วิชาของฉัน** กด **ผู้สอน** ที่การ์ดวิชา;
if (เป็นเจ้าของวิชา?) then (ใช่)
  repeat
    :เลือกอาจารย์ กด **เพิ่ม**;
    backward:แจ้งวิชาที่ชน;
  repeat while (อาจารย์คนนั้นติดสอนในเวลาเดียวกัน?) is (ติด) not (ว่าง)
  :เพิ่มสำเร็จ + แจ้งอาจารย์ที่ถูกเพิ่ม;
else (เป็นผู้สอนร่วม)
  :ดูรายชื่อผู้สอนได้อย่างเดียว;
endif
:เมนู **สรุปสถิติ**
เลือกช่วงวันที่ของเทอม;
:เห็นจำนวนคาบ งด ชดเชย สอบ
ต่อวิชาและรายเดือน;
stop
@enduml
```

</details>

### 8.5 เจ้าหน้าที่วิชาการ: ตั้งต้นก่อนเปิดเทอม

เกี่ยวข้องกับ UC-23, UC-13, UC-16

![User Flow: เจ้าหน้าที่วิชาการ: ตั้งต้นก่อนเปิดเทอม](uml/uf-05-staff-setup.svg)

<details>
<summary>โค้ด PlantUML</summary>

```plantuml
@startuml uf-05-staff-setup
!theme plain
skinparam defaultFontName Tahoma
skinparam backgroundColor white
title UF-05 เจ้าหน้าที่วิชาการ: ตั้งต้นก่อนเปิดเทอม

start
:ได้ตารางสอนจากอาจารย์;
if (อาจารย์มีบัญชีแล้ว?) then (ยัง)
  :เมนู **บัญชีอาจารย์**
  สร้างบัญชี (ใช้งานได้ทันที);
else (มีแล้ว)
endif
repeat
  :เมนู **วิชาทั้งหมด** กด **สร้างวิชา**
  เลือกอาจารย์ วัน เวลา ห้อง;
repeat while (อาจารย์สอนซ้อน หรือห้องไม่ว่าง?) is (ใช่) not (ผ่าน)
if (มีผู้สอนร่วม?) then (มี)
  :กด **ผู้สอน** เพิ่มผู้สอนร่วม;
else (ไม่มี)
endif
:วิชาพร้อมให้นักศึกษาลงทะเบียน;
stop
@enduml
```

</details>

### 8.6 เจ้าหน้าที่ห้องเรียน: จองห้อง

เกี่ยวข้องกับ UC-34, UC-33, UC-31

![User Flow: เจ้าหน้าที่ห้องเรียน: จองห้อง](uml/uf-06-room-booking.svg)

<details>
<summary>โค้ด PlantUML</summary>

```plantuml
@startuml uf-06-room-booking
!theme plain
skinparam defaultFontName Tahoma
skinparam backgroundColor white
title UF-06 เจ้าหน้าที่ห้องเรียน: จองห้อง

start
:มีคำขอใช้ห้อง;
repeat
  :เมนู **ค้นหาห้องว่าง**
  ใส่วันที่ เวลา จำนวนที่นั่ง;
  backward:ลองวันหรือเวลาอื่น;
repeat while (ไม่มีห้องว่าง?) is (ใช่) not (มีห้องว่าง)
:เมนู **ห้องเรียน** กด **ตารางการใช้ห้อง** ของห้องนั้น
เลื่อนไปวันที่ต้องการ;
repeat
  :กรอกเวลาและวัตถุประสงค์
  กด **จองห้อง**;
  backward:แจ้งว่าชนกับอะไร;
repeat while (เวลาทับกับรายการอื่นในวันนั้น?) is (ทับ) not (ว่าง)
:จองสำเร็จ ห้องถูกกันไว้
ดูหรือยกเลิกได้ที่เมนู **การจองห้อง**;
stop
@enduml
```

</details>

### 8.7 แอดมิน: อนุมัติอาจารย์ที่สมัครเอง

เกี่ยวข้องกับ UC-46

![User Flow: แอดมิน: อนุมัติอาจารย์ที่สมัครเอง](uml/uf-07-admin-approve.svg)

<details>
<summary>โค้ด PlantUML</summary>

```plantuml
@startuml uf-07-admin-approve
!theme plain
skinparam defaultFontName Tahoma
skinparam backgroundColor white
title UF-07 แอดมิน: อนุมัติอาจารย์ที่สมัครเอง

start
:ได้อีเมลแจ้ง "มีอาจารย์สมัครใหม่";
:เมนู **ภาพรวม**
เห็นแถบ "มีอาจารย์รออนุมัติ";
:เมนู **รออนุมัติ**;
if (ผู้สมัครยืนยันอีเมลแล้ว?) then (ยัง)
  :ปุ่มอนุมัติกดไม่ได้
  รอผู้สมัครยืนยันอีเมล;
  stop
else (แล้ว)
endif
if (ข้อมูลน่าเชื่อถือ?) then (ใช่)
  :กด **อนุมัติ**;
  :อาจารย์ได้อีเมล และเข้าสู่ระบบได้;
else (ไม่)
  :กด **ปฏิเสธ** + ใส่เหตุผล;
  :ผู้สมัครได้อีเมลแจ้งเหตุผล;
endif
stop
@enduml
```

</details>

### 8.8 ผู้ดูแลระบบ: ยกเลิกคาบฉุกเฉินและตรวจสอบย้อนหลัง

เกี่ยวข้องกับ UC-43, UC-45

![User Flow: ผู้ดูแลระบบ: ยกเลิกคาบฉุกเฉินและตรวจสอบย้อนหลัง](uml/uf-08-emergency-audit.svg)

<details>
<summary>โค้ด PlantUML</summary>

```plantuml
@startuml uf-08-emergency-audit
!theme plain
skinparam defaultFontName Tahoma
skinparam backgroundColor white
title UF-08 ผู้ดูแลระบบ: ยกเลิกคาบฉุกเฉินและตรวจสอบย้อนหลัง

start
:อาจารย์ติดต่อไม่ได้ / มีเหตุฉุกเฉิน;
:เมนู **วิชาทั้งหมด**
กด **ยกเลิกฉุกเฉิน** ที่วิชานั้น;
repeat
  :อ่านคำเตือน เลือกวันที่
  ใส่เหตุผล;
repeat while (เหตุผลสั้นกว่า 10 ตัวอักษร?) is (ใช่) not (ครบ)
:กดยืนยันอีกครั้ง;
:นักศึกษาและอาจารย์ทุกคนในวิชา
ได้รับ "แจ้งเตือนด่วน";
:เมนู **ประวัติการใช้งาน**
ติ๊ก **เฉพาะฉุกเฉิน**;
:มีหลักฐานว่าใครยกเลิก เมื่อไร เพราะอะไร;
stop
@enduml
```

</details>

---

## 9. Activity Diagram

Activity Diagram แสดง**ลำดับการทำงานของระบบ** รวมทุกเงื่อนไขที่ระบบตรวจ (UML Activity Diagram แบบมี swimlane)
แต่ละคอลัมน์ (swimlane) คือผู้ที่ทำงานส่วนนั้น · ● เริ่ม · ◇ ตรวจเงื่อนไข (ไม่ผ่านข้อไหนก็จบที่ข้อนั้น) · ◉ จบ

### 9.1 สมัครสมาชิกและยืนยันอีเมล (OTP)

เกี่ยวข้องกับ UC-01, UC-02, UC-03

![Activity: สมัครสมาชิกและยืนยันอีเมล (OTP)](uml/act-01-register-otp.svg)

<details>
<summary>โค้ด PlantUML</summary>

```plantuml
@startuml act-01-register-otp
!theme plain
skinparam defaultFontName Tahoma
skinparam backgroundColor white
title ACT-01 สมัครสมาชิกและยืนยันอีเมล (OTP)

|ผู้สมัคร|
start
:กรอกฟอร์มสมัคร;
|ระบบ|
if (สมัครจาก IP นี้เกิน 5 ครั้งต่อชั่วโมง?) then (เกิน)
  :ตอบ 429 สมัครถี่เกินไป;
  stop
else (ไม่เกิน)
endif
if (ข้อมูลครบ, รหัสผ่าน ≥ 8 ตัว และ role เป็น student หรือ teacher?) then (ไม่ผ่าน)
  :ตอบข้อผิดพลาด;
  stop
else (ผ่าน)
endif
if (อีเมลนี้มีบัญชีอยู่แล้ว?) then (มี)
  if (บัญชีนั้นยืนยันอีเมลแล้ว?) then (แล้ว)
    :ตอบ "อีเมลนี้ถูกใช้ไปแล้ว";
    stop
  else (ยัง)
    :สมัครทับบัญชีที่ยังไม่ยืนยัน
    (ข้อมูลและรหัสผ่านเป็นของคนสมัครล่าสุด)
    ส่งรหัสใหม่ถ้าส่งครั้งล่าสุดเกิน 60 วินาที;
  endif
else (ไม่มี)
  :สร้างบัญชี email_verified = 0
  student = active · teacher = pending;
  :สุ่มรหัส 6 หลัก เก็บแบบ hash
  หมดอายุ 10 นาที · ส่งอีเมล;
endif
repeat
  |ผู้สมัคร|
  :กรอกรหัส OTP + รหัสผ่านที่ตั้งไว้
  (หน้าเว็บใส่รหัสผ่านให้ถ้าเพิ่งกรอก);
  |ระบบ|
  if (รหัสหมดอายุ หรือผิดครบ 5 ครั้ง?) then (ใช่)
    |ผู้สมัคร|
    :กด **ส่งรหัสใหม่**;
    |ระบบ|
    if (ส่งครั้งล่าสุดผ่านไป 60 วินาทีแล้ว?) then (ใช่)
      :ออกรหัสใหม่ + ส่งอีเมล;
    else (ยัง)
      :ตอบ "กรุณารออีก N วินาที";
    endif
  elseif (รหัส OTP และรหัสผ่านถูกทั้งคู่?) then (ไม่)
    :นับครั้งที่ผิด +1;
  else (ถูก)
    :email_verified = 1 · ลบรหัส;
  endif
repeat while (ยืนยันสำเร็จแล้ว?) is (ยัง) not (สำเร็จ)
if (เป็นอาจารย์?) then (ใช่)
  :แจ้ง admin ทุกคนให้อนุมัติ;
else (ไม่)
endif
|ผู้สมัคร|
:ไปหน้าเข้าสู่ระบบ;
stop
@enduml
```

</details>

### 9.2 เข้าสู่ระบบและการหมดอายุ session

เกี่ยวข้องกับ UC-04, UC-05

![Activity: เข้าสู่ระบบและการหมดอายุ session](uml/act-02-login-session.svg)

<details>
<summary>โค้ด PlantUML</summary>

```plantuml
@startuml act-02-login-session
!theme plain
skinparam defaultFontName Tahoma
skinparam backgroundColor white
title ACT-02 เข้าสู่ระบบและการหมดอายุ session

|ผู้ใช้ / หน้าเว็บ|
start
:กรอกอีเมล + รหัสผ่าน;
|ระบบ|
if (ล็อกอินผิดเกินกำหนด?\n5 ครั้งต่อ 15 นาทีต่อบัญชี · 20 ครั้งต่อ IP) then (เกิน)
  :ตอบ 429 พักการเข้าสู่ระบบชั่วคราว;
  stop
else (ไม่เกิน)
endif
if (พบอีเมล และรหัสผ่านตรง?) then (ไม่)
  :ตอบ 401;
  stop
else (ใช่)
endif
if (ยืนยันอีเมลแล้ว?) then (ยัง)
  :ตอบ 403 และพาไปหน้ายืนยันอีเมล;
  stop
else (แล้ว)
endif
if (สถานะ active?) then (pending หรือ rejected)
  :ตอบ 403;
  stop
else (active)
endif
:สร้าง session ใหม่ ล้าง session ที่หมดอายุ
ออก token อายุ 1 ชม. ฝังเลข session;
repeat
  |ผู้ใช้ / หน้าเว็บ|
  :ใช้งานระบบ;
  |ระบบ|
  :ทุกคำขอ: ตรวจ token
  + บัญชีและ session ในฐานข้อมูล;
  if (token เหลือไม่ถึง 10 นาที และยังใช้งานอยู่?) then (ใช่)
    if (ใช้งานต่อเนื่องเกิน 12 ชั่วโมง?) then (ไม่เกิน)
      :ออก token ใหม่ ใช้ role ล่าสุด;
    else (เกิน)
      :ไม่ต่ออายุ;
    endif
  else (ไม่)
  endif
repeat while (ยังใช้งานต่อได้?\nไม่ได้หยุดใช้ 30 นาที · ไม่ได้กดออก\nบัญชีและ session ยังอยู่ · token ยังไม่หมด) is (ใช่) not (ไม่)
:ลบ session นี้
token เดิมใช้ไม่ได้ทันที;
|ผู้ใช้ / หน้าเว็บ|
:ออกจากระบบ + บอกเหตุผล;
stop
@enduml
```

</details>

### 9.3 ลงทะเบียนวิชา

เกี่ยวข้องกับ UC-10

![Activity: ลงทะเบียนวิชา](uml/act-03-enroll.svg)

<details>
<summary>โค้ด PlantUML</summary>

```plantuml
@startuml act-03-enroll
!theme plain
skinparam defaultFontName Tahoma
skinparam backgroundColor white
title ACT-03 ลงทะเบียนวิชา

|นักศึกษา|
start
:เลือกวิชา กด ลงทะเบียน;
|ระบบ|
if (role = student?) then (ไม่ใช่)
  :ตอบ 403;
  stop
else (ใช่)
endif
if (วิชามีอยู่จริง?) then (ไม่มี)
  :ตอบ 404;
  stop
else (มี)
endif
if (ลงวิชานี้ไปแล้ว?) then (ลงแล้ว)
  :ตอบ 400;
  stop
else (ยัง)
endif
:ดึงวิชาที่ลงไว้ทั้งหมด;
if (วันเดียวกัน และช่วงเวลาทับกัน?\nเริ่มใหม่ < จบเดิม และ จบใหม่ > เริ่มเดิม) then (ชน)
  :ตอบ 409 "เวลาเรียนชน";
  stop
else (ไม่ชน)
endif
:บันทึก enrollments;
|นักศึกษา|
:เห็นวิชาในตารางเรียน;
stop
@enduml
```

</details>

### 9.4 สอนชดเชย 1 ครั้ง

เกี่ยวข้องกับ UC-18

![Activity: สอนชดเชย 1 ครั้ง](uml/act-04-makeup.svg)

<details>
<summary>โค้ด PlantUML</summary>

```plantuml
@startuml act-04-makeup
!theme plain
skinparam defaultFontName Tahoma
skinparam backgroundColor white
title ACT-04 สอนชดเชย 1 ครั้ง

|อาจารย์|
start
:เลือกวันที่งด วันใหม่ เวลา ห้อง เหตุผล;
|ระบบ|
if (วันที่ทั้งสองยังไม่ผ่าน และเวลาถูกรูปแบบ?) then (ไม่)
  :ตอบ 400;
  stop
else (ใช่)
endif
if (เป็นผู้สอนของวิชานี้?\nเจ้าของวิชาหรือผู้สอนร่วม) then (ไม่ใช่)
  :ตอบ 403;
  stop
else (ใช่)
endif
if (วันที่งดตรงกับวันเรียนของวิชา\nและยังไม่ถูกงดหรือย้ายไปแล้ว?) then (ไม่)
  :ตอบ 400;
  stop
else (ใช่)
endif
if (ห้องมีอยู่และเปิดใช้งาน?) then (ไม่)
  :ตอบ 400;
  stop
else (ใช่)
endif
if (ห้องว่าง?\nเทียบคาบประจำ สอบ ชดเชย การจอง) then (ไม่ว่าง)
  :ตอบ 409 พร้อมสิ่งที่ชน;
  stop
else (ว่าง)
endif
if (ผู้สอนทุกคนว่างในวันนั้น?) then (ชน)
  :ตอบ 409 พร้อมวิชาที่ชน;
  stop
else (ว่าง)
endif
if (นักศึกษาทุกคนว่างในวันนั้น?\nคาบเรียน สอบ ชดเชย) then (ชน)
  :ตอบ 409 พร้อมรายชื่อนักศึกษาที่ชน;
  stop
else (ว่าง)
endif
:บันทึก cancelled_classes + makeup_classes
ไม่แก้ตารางวิชา;
:แจ้งนักศึกษาทุกคน
อีเมล + SMS + ในระบบ;
:บันทึก Audit Log;
|อาจารย์|
:เห็นข้อความสำเร็จ;
stop
@enduml
```

</details>

> **งดเรียน 1 ครั้ง** ใช้ลำดับเดียวกันแต่สั้นกว่า: ตรวจวันที่ → ผู้สอน → วันเรียน → งดซ้ำ → บันทึก `cancelled_classes` → แจ้งนักศึกษา
> **ยกเลิกการงด/ชดเชย** ตรวจเพิ่มว่ายังไม่ถึงวัน, ห้องเดิมยังว่าง และต้องไม่ใช่รายการฉุกเฉิน

### 9.5 ยกเลิกคาบฉุกเฉิน (Break-glass)

เกี่ยวข้องกับ UC-43

![Activity: ยกเลิกคาบฉุกเฉิน (Break-glass)](uml/act-05-emergency-cancel.svg)

<details>
<summary>โค้ด PlantUML</summary>

```plantuml
@startuml act-05-emergency-cancel
!theme plain
skinparam defaultFontName Tahoma
skinparam backgroundColor white
title ACT-05 ยกเลิกคาบฉุกเฉิน (Break-glass)

|ผู้ดูแลระบบ / แอดมิน|
start
:เลือกวิชา วันที่ ใส่เหตุผล;
:ยืนยันในหน้าต่างเตือน;
|ระบบ|
if (role = system_admin หรือ admin?) then (ไม่ใช่)
  :ตอบ 403;
  stop
else (ใช่)
endif
if (เหตุผลอย่างน้อย 10 ตัวอักษร\nและวันที่ยังไม่ผ่าน?) then (ไม่ผ่าน)
  :ตอบ 400;
  stop
else (ผ่าน)
endif
if (เป็นวันเรียนของวิชา และยังไม่ถูกงด?) then (ไม่ผ่าน)
  :ตอบ 400;
  stop
else (ผ่าน)
endif
:บันทึกงดเรียน emergency = 1
เหตุผลขึ้นต้นว่า [ฉุกเฉิน];
:แจ้งด่วนถึงนักศึกษาและอาจารย์ทุกคนในวิชา;
:Audit Log ติดป้าย "ฉุกเฉิน";
:ล็อกรายการ: อาจารย์ยกเลิกคืนเองไม่ได้;
|ผู้ดูแลระบบ / แอดมิน|
:เห็นข้อความสำเร็จ;
stop
@enduml
```

</details>

### 9.6 จองห้อง

เกี่ยวข้องกับ UC-31

![Activity: จองห้อง](uml/act-06-room-booking.svg)

<details>
<summary>โค้ด PlantUML</summary>

```plantuml
@startuml act-06-room-booking
!theme plain
skinparam defaultFontName Tahoma
skinparam backgroundColor white
title ACT-06 จองห้อง

|เจ้าหน้าที่ห้องเรียน / แอดมิน|
start
:เลือกห้อง วันที่ เวลา วัตถุประสงค์;
|ระบบ|
if (ข้อมูลครบ วันที่ยังไม่ผ่าน\nเวลาถูกรูปแบบ?) then (ไม่ผ่าน)
  :ตอบ 400;
  stop
else (ผ่าน)
endif
if (ห้องมีอยู่และเปิดใช้งาน?) then (ไม่)
  :ตอบ 400;
  stop
else (ใช่)
endif
:ดึงการใช้ห้องวันนั้น;
if (ทับกับคาบประจำที่ไม่ได้งด\nสอบ ชดเชย หรือการจองอื่น?) then (ทับ)
  :ตอบ 409 ห้องถูกใช้โดยอะไร เวลาไหน;
  stop
else (ว่าง)
endif
:บันทึก room_bookings status = active;
|เจ้าหน้าที่ห้องเรียน / แอดมิน|
:เห็นการจองในตารางการใช้ห้อง;
stop
@enduml
```

</details>

### 9.7 การบันทึก Audit Log (ทำงานกับทุกคำขอ)

เกี่ยวข้องกับ ทุก use case ที่สร้าง / แก้ / ลบข้อมูล

![Activity: การบันทึก Audit Log (ทำงานกับทุกคำขอ)](uml/act-07-audit-log.svg)

<details>
<summary>โค้ด PlantUML</summary>

```plantuml
@startuml act-07-audit-log
!theme plain
skinparam defaultFontName Tahoma
skinparam backgroundColor white
title ACT-07 การบันทึก Audit Log (ทำงานกับทุกคำขอ)

|ระบบ (audit middleware)|
start
:รับคำขอ;
if (เป็นคำขอดูข้อมูล GET?) then (ใช่)
  :ไม่บันทึก;
  stop
else (สร้าง / แก้ / ลบ)
endif
:ทำงานตามปกติ แล้วรอส่งผลลัพธ์;
if (สำเร็จ หรือเป็นล็อกอินที่ล้มเหลว?) then (ไม่)
  :ไม่บันทึก;
  stop
else (ใช่)
endif
:ซ่อนรหัสผ่าน / OTP / token เป็น ***;
:บันทึก ใคร role ทำอะไร path
รายละเอียด IP เวลา ป้ายฉุกเฉิน;
stop
@enduml
```

</details>

---

## 10. ความปลอดภัย

| ภัยคุกคาม | การป้องกัน |
|---|---|
| ปลอมตัวเป็นผู้อื่น | JWT ทุก endpoint · ใช้ id จาก token ไม่รับ id ผู้ใช้จากฟอร์ม · ตรวจบัญชีในฐานข้อมูลทุกคำขอ |
| เดารหัสผ่าน | Rate limit ล็อกอิน (ต่อบัญชีและต่อ IP) · รหัสผ่าน hash ด้วย bcrypt |
| สมัครด้วยอีเมลคนอื่น | OTP ยืนยันอีเมล (hash, หมดอายุ 10 นาที, ผิดได้ 5 ครั้ง) |
| แอบอ้างเป็นอาจารย์ | อาจารย์ที่สมัครเองต้องยืนยันอีเมลและรอ admin อนุมัติ |
| สมัครเป็น admin | สมัครเองได้แค่ student / teacher |
| บัญชีถูกระงับแต่ token ยังใช้ได้ | ตรวจสถานะในฐานข้อมูลทุกคำขอ → ถูกตัดออกทันที |
| ลืมออกจากระบบ | ไม่ได้ใช้งาน 30 นาทีออกเอง · session ยาวสุด 12 ชม. |
| token ถูกขโมยหลังออกจากระบบ | ออกจากระบบ = ลบ session ที่ server → token นั้นใช้ไม่ได้ทันที |
| ใช้สิทธิ์ผู้ดูแลผิดทาง | Audit Log อ่านอย่างเดียว · ยกเลิกฉุกเฉินบังคับเหตุผลและติดป้าย · system_admin ลบผู้ใช้/เปลี่ยน role ไม่ได้ |
| ค่าลับหลุด | เก็บใน `.env` ไม่ขึ้น git · repo เป็น private |

---

## 11. ข้อจำกัดและงานต่อไป

**ข้อจำกัดปัจจุบัน**
- SMS เป็นการจำลอง (แสดงใน log ของ server)
- ห้องอ้างอิงด้วยรหัส จึงเปลี่ยนรหัสห้องไม่ได้
- "เทอม" ใน Dashboard ใช้ช่วงวันที่ที่เลือกเอง ยังไม่มีตารางกำหนดเทอม

**งานต่อไป**
1. Deploy ขึ้น server จริง (Railway) พร้อมฐานข้อมูล Supabase
2. แจ้งเตือนผ่าน LINE (Messaging API) — ต้องมี URL https จริงก่อน
3. SMS จริงผ่าน Twilio (เมื่อมีงบ)

---

## ภาคผนวก: แก้และสร้างรูป UML ใหม่

รูปในข้อ 6, 8 และ 9 สร้างจากโค้ด PlantUML ในไฟล์นี้ เก็บไว้ที่ `docs/uml/*.svg`

**ดูโค้ดเป็นรูปใน VS Code:** ติดตั้งส่วนขยาย *PlantUML* (jebbs) แล้วเปิด Preview ของไฟล์นี้ (`Ctrl + Shift + V`) หรือวางเคอร์เซอร์ในโค้ดแล้วกด `Alt + D`

**แก้โค้ดแล้วสร้างรูปใหม่ทั้งหมด** (ต้องมี Java + ไฟล์ [plantuml.jar](https://plantuml.com/download)):

```bash
cd docs
java -jar plantuml.jar -charset UTF-8 -tsvg -o uml system-design.md
```

PlantUML จะอ่านทุกบล็อก `@startuml <ชื่อ>` ในไฟล์ แล้วสร้าง `uml/<ชื่อ>.svg` ให้ (บล็อก Mermaid ไม่ถูกแตะ)
ไม่ต้องติดตั้งอะไรก็ได้: คัดลอกโค้ดไปวางที่ [plantuml.com/plantuml](https://www.plantuml.com/plantuml) แล้วดาวน์โหลดรูป
