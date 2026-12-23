package app.baytna.life;
import android.app.Activity;
import android.os.Bundle;
import android.os.OutcomeReceiver;
import android.health.connect.*;
import android.health.connect.datatypes.SleepSessionRecord;
import java.time.*;
import java.util.function.LongConsumer;

public final class SleepPrivacy extends Activity {
    @Override protected void onCreate(Bundle state){
        super.onCreate(state);
        android.widget.TextView text=new android.widget.TextView(this);
        text.setPadding(48,120,48,48);
        text.setText("يقرأ تاسكي إجمالي النوم لليوم المحدد عند طلبك فقط. يُحفظ محليًا بعد تأكيدك. يمكنك سحب الإذن في Health Connect.");
        setContentView(text);
    }
    static void read(Activity host,String day,String zone,LongConsumer result){
        try {
            HealthConnectManager manager=host.getSystemService(HealthConnectManager.class);
            if(manager==null){result.accept(-1);return;}
            ZoneId z=ZoneId.of(zone);
            LocalDate date=LocalDate.parse(day);
            TimeRangeFilter filter=new TimeInstantRangeFilter.Builder().setStartTime(date.atStartOfDay(z).toInstant())
                .setEndTime(date.plusDays(1).atStartOfDay(z).toInstant()).build();
            AggregateRecordsRequest<Long> req=new AggregateRecordsRequest.Builder<Long>(filter)
                .addAggregationType(SleepSessionRecord.SLEEP_DURATION_TOTAL).build();
            manager.aggregate(req,host.getMainExecutor(),new OutcomeReceiver<AggregateRecordsResponse<Long>,HealthConnectException>(){
                public void onResult(AggregateRecordsResponse<Long> r){
                    Long value=r.get(SleepSessionRecord.SLEEP_DURATION_TOTAL);
                    result.accept(value==null?0:Math.round(value/60000.0));
                }
                public void onError(HealthConnectException e){result.accept(-2);}
            });
        }catch(RuntimeException|LinkageError e){result.accept(-1);}
    }
}
