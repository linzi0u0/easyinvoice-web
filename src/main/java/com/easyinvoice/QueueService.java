package com.easyinvoice;

import java.time.*;
import java.util.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Service
@Transactional
class QueueService {
    private final Accounts users;
    private final Batches batches;
    private final Tasks tasks;
    private final Results results;
    private final Events events;

    QueueService(Accounts users, Batches batches, Tasks tasks, Results results, Events events) {
        this.users=users;
        this.batches=batches;
        this.tasks=tasks;
        this.results=results;
        this.events=events;
    }

    record Invoice(@Pattern(regexp="(?:[0-9]{10}|[0-9]{12})?") String invoiceCode,
                   @NotNull @Pattern(regexp="[0-9]{8}|[0-9]{20}") String invoiceNumber,
                   @NotNull @Pattern(regexp="[0-9]{8}") String date,
                   @NotNull @Pattern(regexp="-?[0-9]{1,12}(\\.[0-9]{1,2})?") String amount) {}
    record Create(@Size(max=80) String name, @NotEmpty @Size(max=100) List<@NotNull @Valid Invoice> items) {}
    record Report(@NotBlank @Size(max=120) String outcome, @Size(max=4000) String detail,
                  @Size(max=2800000) String screenshotBase64, Boolean failed) {}
    record View(UUID id, UUID batchId, String invoiceCode, String invoiceNumber, String date,
                String amount, String status, int attempts, String outcome, String detail) {}
    record Bundle(List<View> tasks, Map<UUID,byte[]> images) {}
    record Summary(UUID id,String name,Instant createdAt,int total,long done,long failed) {}

    private static ResponseStatusException missing() { return new ResponseStatusException(NOT_FOUND); }

    UUID create(UUID owner, Create input) {
        var b=new Batch();
        b.owner=owner;
        b.name=input.name()==null || input.name().isBlank() ? "发票批次" : input.name();
        batches.save(b);
        int i=0;
        for(var item:input.items()) {
            if(item.invoiceNumber().length()==8 && (item.invoiceCode()==null || item.invoiceCode().isBlank()))
                throw new ResponseStatusException(BAD_REQUEST,"8 位号码需同时提供发票代码");
            try { LocalDate.parse(item.date(),java.time.format.DateTimeFormatter.BASIC_ISO_DATE); }
            catch(DateTimeException e) { throw new ResponseStatusException(BAD_REQUEST,"开票日期无效"); }
            var t=new Task();
            t.owner=owner;
            t.batchId=b.id;
            t.sequenceNo=i++;
            t.invoiceNumber=item.invoiceNumber();
            t.invoiceCode=Objects.requireNonNullElse(item.invoiceCode(),"");
            t.invoiceDate=item.date();
            t.amount=item.amount();
            tasks.save(t);
        }
        return b.id;
    }

    List<Summary> list(UUID owner) {
        return batches.findTop100ByOwnerOrderByCreatedAtDesc(owner).stream().map(b -> {
            var rows=tasks.findByBatchIdOrderBySequenceNo(b.id);
            return new Summary(b.id,b.name,b.createdAt,rows.size(),
                rows.stream().filter(t -> t.status.equals("done")).count(),
                rows.stream().filter(t -> t.status.equals("failed")).count());
        }).toList();
    }

    private View view(Task t, Receipt result) {
        return new View(t.id,t.batchId,t.invoiceCode,t.invoiceNumber,t.invoiceDate,t.amount,
            t.status,t.attempts,result==null?null:result.outcome,result==null?null:result.detail);
    }

    private Task own(UUID owner,UUID id) {
        return tasks.findByIdAndOwner(id,owner).orElseThrow(QueueService::missing);
    }

    View get(UUID owner,UUID id) {
        return view(own(owner,id),results.findByTaskId(id).orElse(null));
    }

    Bundle bundle(UUID owner,UUID batchId,boolean withImages) {
        batches.findByIdAndOwner(batchId,owner).orElseThrow(QueueService::missing);
        var images=new LinkedHashMap<UUID,byte[]>();
        var rows=new ArrayList<View>();
        int size=0;
        for(var t:tasks.findByBatchIdOrderBySequenceNo(batchId)) {
            var r=results.findByTaskId(t.id).orElse(null);
            if(withImages && r!=null && r.screenshot!=null) {
                size+=r.screenshot.length;
                if(size>32*1024*1024) throw new ResponseStatusException(PAYLOAD_TOO_LARGE,"截图合计超过 32 MB");
                images.put(t.id,r.screenshot);
            }
            rows.add(view(t,r));
        }
        return new Bundle(rows,images);
    }

    View next(UUID owner) {
        var user=users.locked(owner).orElseThrow(QueueService::missing);
        if(user.pauseUntil!=null && user.pauseUntil.isAfter(Instant.now()))
            throw new ResponseStatusException(TOO_MANY_REQUESTS,"已暂停，请稍后手动继续");
        var current=tasks.findFirstByOwnerAndStatusOrderByCreatedAtAscSequenceNoAsc(owner,"running");
        if(current.isPresent()) return view(current.get(),null);
        var t=tasks.findFirstByOwnerAndStatusOrderByCreatedAtAscSequenceNoAsc(owner,"pending").orElse(null);
        if(t==null) return null;
        if(user.quota>=0 && user.used>=user.quota)
            throw new ResponseStatusException(PAYMENT_REQUIRED,"次数不足");
        t.status="running";
        t.updatedAt=Instant.now();
        t.attempts++;
        return view(t,null);
    }

    View report(UUID owner, UUID taskId, Report input) {
        var user=users.locked(owner).orElseThrow(QueueService::missing);
        var task=own(owner,taskId);
        byte[] image=decodeImage(input.screenshotBase64());
        boolean failed=Boolean.TRUE.equals(input.failed()) ||
            input.outcome().matches("(?i).*(验证码错误|验证码失效|访问过于频繁|failed|captcha-error|captcha-expired|rate-limited).*");
        String status=failed?"failed":"done";
        var old=results.findByTaskId(taskId).orElse(null);
        if(old!=null && task.status.equals(status) && old.outcome.equals(input.outcome())
                && Objects.equals(old.detail,input.detail()) && Arrays.equals(old.screenshot,image))
            return view(task,old);
        if(!task.status.equals("running"))
            throw new ResponseStatusException(CONFLICT,"只能提交已领取且尚未完成的任务");
        if (image!=null && results.screenshotBytes(task.batchId)+image.length>32L*1024*1024)
            throw new ResponseStatusException(PAYLOAD_TOO_LARGE,"本批截图合计超过 32 MB，请不附图提交");
        var r=new Receipt();
        r.taskId=task.id;
        r.outcome=input.outcome();
        r.detail=input.detail();
        r.screenshot=image;
        r.imageSize=image==null?0:image.length;
        results.save(r);
        task.status=status;
        task.updatedAt=Instant.now();
        if(!failed) user.used++;
        return view(task,r);
    }

    private byte[] decodeImage(String data) {
        if(data==null || data.isBlank()) return null;
        try {
            var bytes=Base64.getDecoder().decode(data.replaceFirst("^data:image/png;base64,",""));
            if(bytes.length>2*1024*1024 || bytes.length<8 ||
                    !HexFormat.of().formatHex(bytes,0,8).equals("89504e470d0a1a0a"))
                throw new IllegalArgumentException();
            return bytes;
        } catch(IllegalArgumentException ex) {
            throw new ResponseStatusException(BAD_REQUEST,"仅支持 2 MB 以内 PNG 截图");
        }
    }

    Map<String,Object> state(UUID owner, String phase) {
        var user=users.locked(owner).orElseThrow(QueueService::missing);
        if(phase!=null) {
            var event=new Audit();
            event.owner=owner;
            event.eventType="rate-limit";
            event.phase=phase;
            events.save(event);
            user.pauseUntil=Instant.now().plusSeconds(300);
        }
        return Map.of("switchProxy",false,"paused",user.pauseUntil!=null && user.pauseUntil.isAfter(Instant.now()),
            "resumeAfter",user.pauseUntil==null?"":user.pauseUntil.toString());
    }
}
