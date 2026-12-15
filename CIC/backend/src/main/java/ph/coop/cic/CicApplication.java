package ph.coop.cic;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

/** The stand-alone CIC submission server: borrowers and loans are imported from a file, and the CSDF file is built, checked, made final and encrypted here. */
@SpringBootApplication
public class CicApplication {
    public static void main(String[] args) {
        SpringApplication.run(CicApplication.class, args);
    }
}
