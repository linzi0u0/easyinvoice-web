package com.easyinvoice;

import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import com.fasterxml.jackson.databind.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Service
class PythonTools {
    private final String python;
    private final ObjectMapper json;
    private final Semaphore slots = new Semaphore(2);

    PythonTools(@Value("${PYTHON_BIN:python}") String python,ObjectMapper json) {
        this.python=python;
        this.json=json;
    }

    interface Job<T> { T run(Path dir) throws IOException,InterruptedException; }

    private <T> T isolated(Job<T> job) {
        if(!slots.tryAcquire()) throw new ResponseStatusException(TOO_MANY_REQUESTS,"处理繁忙，请稍后再试");
        Path dir=null;
        try {
            dir=Files.createTempDirectory("easyinvoice-");
            return job.run(dir);
        } catch(InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new ResponseStatusException(SERVICE_UNAVAILABLE,"处理已中断");
        } catch(IOException e) {
            throw new ResponseStatusException(BAD_GATEWAY,"处理失败，请检查文件或 Python 环境");
        } finally {
            slots.release();
            if(dir!=null) {
                try(var paths=Files.walk(dir)) {
                    for(Path path:paths.sorted(Comparator.reverseOrder()).toList()) Files.deleteIfExists(path);
                } catch(IOException e) {
                    System.getLogger("easyinvoice").log(System.Logger.Level.WARNING,"临时文件未能清理");
                }
            }
        }
    }

    private Path run(Path dir,String script,Path input,String... extra) throws IOException,InterruptedException {
        var stdout=dir.resolve("stdout");
        var cmd=new ArrayList<String>();
        cmd.add(python);
        cmd.add("-B");
        cmd.add("-X");
        cmd.add("utf8");
        cmd.add(Path.of("python",script).toAbsolutePath().toString());
        cmd.add(input.toString());
        Collections.addAll(cmd,extra);
        var builder=new ProcessBuilder(cmd).directory(dir.toFile()).redirectOutput(stdout.toFile())
            .redirectError(ProcessBuilder.Redirect.DISCARD);
        builder.environment().keySet().removeIf(k -> k.startsWith("JWT_") || k.startsWith("BILLING_") || k.startsWith("XORPAY_"));
        var proc=builder.start();
        try {
            if(!proc.waitFor(60,TimeUnit.SECONDS)) throw new ResponseStatusException(GATEWAY_TIMEOUT,"处理超时");
            if(proc.exitValue()!=0 || Files.size(stdout)>1024*1024) throw new IOException();
            return stdout;
        } finally {
            if(proc.isAlive()) proc.destroyForcibly().waitFor();
        }
    }

    JsonNode recognize(MultipartFile file) {
        return isolated(dir -> {
            String type;
            try(InputStream in=file.getInputStream()) {
                String magic=HexFormat.of().formatHex(in.readNBytes(8));
                if(magic.startsWith("255044462d")) type="pdf";
                else if(magic.startsWith("ffd8ff")) type="jpg";
                else if(magic.equals("89504e470d0a1a0a")) type="png";
                else throw new ResponseStatusException(UNSUPPORTED_MEDIA_TYPE,"请上传 PDF、PNG 或 JPEG");
            }
            var input=dir.resolve("invoice."+type);
            file.transferTo(input);
            var output=run(dir,"invoice_ocr.py",input);
            var data=json.readTree(Files.readString(output).strip().lines().reduce((a,b)->b).orElse(""));
            if(data==null || !data.has("fields")) throw new IOException();
            return data;
        });
    }

    Object captcha(String imageBase64,String hint) {
        return isolated(dir -> {
            if(imageBase64==null || imageBase64.isBlank()) throw new ResponseStatusException(BAD_REQUEST,"缺少验证码图片");
            var b64=imageBase64;
            int comma=b64.indexOf(',');
            if(comma>=0) b64=b64.substring(comma+1);
            byte[] bytes;
            try { bytes=Base64.getMimeDecoder().decode(b64); }
            catch(IllegalArgumentException e) { throw new ResponseStatusException(BAD_REQUEST,"验证码图片格式错误"); }
            if(bytes.length==0 || bytes.length>2_000_000) throw new ResponseStatusException(BAD_REQUEST,"验证码图片为空或过大");
            var input=dir.resolve("captcha.png");
            Files.write(input,bytes);
            var output=run(dir,"captcha_ocr.py",input,hint==null?"":hint);
            var data=json.readTree(Files.readString(output).strip().lines().reduce((a,b)->b).orElse(""));
            if(data==null || !data.has("text")) throw new IOException();
            return data;
        });
    }

    byte[] pack(QueueService.Bundle bundle) { return export(bundle,false); }
    byte[] excel(QueueService.Bundle bundle) { return export(bundle,true); }

    private byte[] export(QueueService.Bundle bundle,boolean excel) {
        return isolated(dir -> {
            var files=Files.createDirectory(dir.resolve("results"));
            json.writeValue(files.resolve("results.json").toFile(),bundle.tasks());
            for(var entry:bundle.images().entrySet())
                Files.write(files.resolve(entry.getKey()+".png"),entry.getValue());
            run(dir,"package_results.py",dir);
            return Files.readAllBytes(dir.resolve(excel?"results/results.xlsx":"results.zip"));
        });
    }
}
