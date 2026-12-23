package app.baytna.life;

import android.graphics.*;
import android.graphics.pdf.PdfDocument;
import android.text.*;
import java.io.ByteArrayOutputStream;
import java.io.IOException;

final class AgendaReport {
    private final PdfDocument doc=new PdfDocument();
    private PdfDocument.Page page;
    private int y,num;
    private void label(String text,int x,int at,int color,int size,boolean bold){
        Paint p=new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setColor(color);p.setTextSize(size);
        if(bold)p.setTypeface(Typeface.DEFAULT_BOLD);
        page.getCanvas().drawText(text,x,at,p);
    }
    private void next(){
        if(page!=null)doc.finishPage(page);
        page=doc.startPage(new PdfDocument.PageInfo.Builder(595,842,++num).create());
        label("Tasky",37,39,0xff4438a6,20,true);
        label("8.0.0 /    AGENDA FOR YOUR ASSISTANT",116,38,0xff535e76,10,true);
        label("PRIVATE     /     OFFLINE SNAPSHOT",37,817,0xff535e76,9,false);
        label(""+num,524,817,0xff4438a6,11,true);
        Paint p=new Paint();p.setColor(0xffdadcea);
        page.getCanvas().drawLine(37,53,557,53,p);
        page.getCanvas().drawLine(37,797,557,797,p);
        y=76;
    }
    private void body(String line){
        int level=line.startsWith("# ")?1:line.startsWith("## ")?2:0;
        boolean record=line.startsWith("{");
        if(level>0)y+=8;
        TextPaint style=new TextPaint(Paint.ANTI_ALIAS_FLAG);
        style.setTextSize(level==1?18:level==2?14:record?10:11.5f);
        style.setColor(level==1?0xff40359d:level==2?0xff086b5b:0xff1b2840);
        if(level>0)style.setTypeface(Typeface.DEFAULT_BOLD);
        String content=level==0?line:line.substring(level+1);
        StaticLayout l=StaticLayout.Builder.obtain(content,0,content.length(),style,518)
            .setTextDirection(TextDirectionHeuristics.LTR).setIncludePad(false)
            .setBreakStrategy(Layout.BREAK_STRATEGY_SIMPLE).setHyphenationFrequency(Layout.HYPHENATION_FREQUENCY_NONE)
            .setLineSpacing(2,1.12f).build();
        if(y+l.getHeight()+(level>0?45:0)>788&&l.getHeight()<690)next();
        int start=0;
        while(start<l.getLineCount()){
            if(y>757)next();
            int top=l.getLineTop(start),end=start;
            while(end<l.getLineCount()&&y+l.getLineBottom(end)-top<=787)end++;
            if(end==start){next();continue;}
            int h=l.getLineBottom(end-1)-top;
            Canvas canvas=page.getCanvas();canvas.save();
            canvas.clipRect(35,y,559,y+h);canvas.translate(38,y-top);l.draw(canvas);canvas.restore();
            start=end;y+=h+7;
            if(start<l.getLineCount())next();
        }
    }
    byte[] build(String text)throws IOException{
        try(ByteArrayOutputStream buffer=new ByteArrayOutputStream()){
            next();
            for(String line:text.split("\n"))if(!line.trim().isEmpty())body(line);
            doc.finishPage(page);page=null;doc.writeTo(buffer);
            return buffer.toByteArray();
        }finally{
            if(page!=null)doc.finishPage(page);
            doc.close();
        }
    }
}
