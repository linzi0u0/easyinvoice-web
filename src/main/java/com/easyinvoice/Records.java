package com.easyinvoice;

import java.time.Instant;
import java.util.*;
import jakarta.persistence.*;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

@MappedSuperclass
abstract class Entry {
    @Id @GeneratedValue(strategy = GenerationType.UUID) UUID id;
    Instant createdAt = Instant.now();
}

@Entity @Table(name="users")
class Account extends Entry {
    @Column(unique=true,nullable=false) String email;
    String websiteName;
    String passwordHash;
    String plan = "free";
    int quota = -1;
    int used;
    Instant pauseUntil;
}

@Entity @Table(name="orders")
class Purchase extends Entry {
    UUID owner;
    String plan;
    String status = "pending";
}

@Entity @Table(name="batches",indexes=@Index(columnList="owner"))
class Batch extends Entry {
    UUID owner;
    String name;
}

@Entity @Table(name="tasks",indexes={@Index(columnList="owner,status"),@Index(columnList="batchId")})
class Task extends Entry {
    UUID owner;
    @Column(name="batchId") UUID batchId;
    int sequenceNo;
    String invoiceCode, invoiceNumber, invoiceDate, amount;
    String status = "pending";
    int attempts;
    Instant updatedAt = Instant.now();
}

@Entity @Table(name="results")
class Receipt extends Entry {
    @Column(unique=true) UUID taskId;
    String outcome;
    @Column(length=4000) String detail;
    int imageSize;
    @Lob byte[] screenshot;
}

@Entity @Table(name="events")
class Audit extends Entry {
    UUID owner;
    String eventType, phase;
}

interface Accounts extends JpaRepository<Account, UUID> {
    Optional<Account> findByEmail(String email);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select a from Account a where a.id = :id")
    Optional<Account> locked(@Param("id") UUID id);
}

interface Orders extends JpaRepository<Purchase, UUID> {
    Optional<Purchase> findByIdAndOwner(UUID id, UUID owner);
}

interface Batches extends JpaRepository<Batch, UUID> {
    Optional<Batch> findByIdAndOwner(UUID id, UUID owner);
    List<Batch> findTop100ByOwnerOrderByCreatedAtDesc(UUID owner);
}

interface Tasks extends JpaRepository<Task, UUID> {
    interface Counts {
        UUID getBatchId();
        long getTotal();
        long getRecorded();
        long getFailed();
        long getRunning();
    }
    @Query("""
        select t.batchId as batchId, count(t) as total,
        sum(case when t.status='done' then 1 else 0 end) as recorded,
        sum(case when t.status='failed' then 1 else 0 end) as failed,
        sum(case when t.status='running' then 1 else 0 end) as running
        from Task t where t.owner=:owner and t.batchId in :ids group by t.batchId
        """)
    List<Counts> counts(@Param("owner") UUID owner, @Param("ids") List<UUID> ids);
    Optional<Task> findFirstByOwnerAndBatchIdAndStatusOrderBySequenceNo(UUID owner, UUID batchId, String status);
    Optional<Task> findByIdAndOwner(UUID id, UUID owner);
    List<Task> findByBatchIdOrderBySequenceNo(UUID batchId);
    Optional<Task> findFirstByOwnerAndStatusOrderByCreatedAtAscSequenceNoAsc(UUID owner, String status);
}

interface Results extends JpaRepository<Receipt, UUID> {
    @Query("select coalesce(sum(r.imageSize),0) from Receipt r, Task t where r.taskId=t.id and t.batchId=:id")
    long screenshotBytes(@Param("id") UUID id);

    Optional<Receipt> findByTaskId(UUID id);
}

interface Events extends JpaRepository<Audit, UUID> {}
